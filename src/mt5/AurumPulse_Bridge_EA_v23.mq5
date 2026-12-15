//+------------------------------------------------------------------+
//| AurumPulse Bridge EA v23 - signal-price market/limit trader       |
//| Auto Trade ON: one 0.01 order for each app BUY/SELL notification. |
//| Same quote = market; otherwise Limit, or Stop when the entry is  |
//| on the other side. Every order has a TP sized for USD 1.         |
//| No SL. Every open position force-closes at USD 2 net loss.        |
//| Receives app orders; never generates its own signals.             |
//| Use ONE copy per account. Test on demo first.                     |
//+------------------------------------------------------------------+
#property strict
#property version "23.00"
#include <Trade/Trade.mqh>

input string AppUrl = "https://apfxbot.netlify.app"; // add this exact address to Tools > Options > Expert Advisors > Allow WebRequest
input int RequestTimeoutMs = 8000;   // the standalone app can take a few seconds to answer
input string ConnectKey = "";        // App > Connect MT5 > Generate connect key
input string SymbolSuffix = "m";
input string SymbolPrefix = "";
input int PollSeconds = 2;           // how often the app is asked for a new notification signal
input int MaxTradesPerPair = 5;      // safety cap on open bot positions per pair

const double FIXED_LOT = 0.01;
const double PROFIT_TARGET_USD = 1.00;
const double LOSS_LIMIT_USD = 2.00;
const ulong BRIDGE_MAGIC = 777101;
const string COMMENT_PREFIX = "AP-";
CTrade trade;
string lastStatus = "Starting...";
string baseUrl;
string reportBodies[];
string autoInfo = "checking...";
int netFailures = 0;
datetime lastContact = 0;

// 0 = market, 1 = limit, 2 = stop, -1 = invalid quote/entry.
int EntryMode(bool buy, double current, double entry, double tickSize) {
   if(current <= 0 || entry <= 0 || tickSize <= 0) return -1;
   if(MathAbs(current-entry) <= tickSize*0.5+0.00000001) return 0;
   if(buy) return entry < current ? 1 : 2;
   return entry > current ? 1 : 2;
}

// Round the target away from entry so gross profit is at least targetUsd.
double TargetPrice(bool buy, double entry, double tickSize, double oneTickProfit, double targetUsd) {
   if(tickSize <= 0 || oneTickProfit <= 0) return 0;
   double ticks = MathCeil(targetUsd/oneTickProfit-0.000000001);
   return buy ? entry+tickSize*ticks : entry-tickSize*ticks;
}

// Backup for the broker TP: close at USD 1 net profit or USD 2 net loss.
bool ShouldClose(double net) { return net >= PROFIT_TARGET_USD || net <= -LOSS_LIMIT_USD; }
bool QuickFailure(ulong elapsedMs) { return elapsedMs < 1000; }

bool IsOurPosition() {
   return (ulong)PositionGetInteger(POSITION_MAGIC) == BRIDGE_MAGIC
      && StringFind(PositionGetString(POSITION_COMMENT), COMMENT_PREFIX) == 0;
}

bool Tradable(string sym) {
   return SymbolSelect(sym, true) && SymbolInfoInteger(sym, SYMBOL_TRADE_MODE) != SYMBOL_TRADE_MODE_DISABLED;
}

// Finds exact/suffix inputs first, then any tradable broker symbol beginning with the market name.
string Resolve(string base) {
   string candidates[4];
   candidates[0] = SymbolPrefix + base + SymbolSuffix;
   candidates[1] = base + SymbolSuffix;
   candidates[2] = base;
   candidates[3] = SymbolPrefix + base;
   for(int i=0; i<4; i++)
      if(Tradable(candidates[i])) return candidates[i];
   string best = "";
   string want = base; StringToUpper(want);
   int total = SymbolsTotal(false);
   for(int j=0; j<total; j++) {
      string name = SymbolName(j, false);
      string up = name; StringToUpper(up);
      int at = StringFind(up, want);
      if(at < 0 || at > StringLen(SymbolPrefix)) continue;
      if(!Tradable(name)) continue;
      if(best == "" || StringLen(name) < StringLen(best)) best = name;
   }
   return best;
}

double TickSize(string symbol) {
   double size = SymbolInfoDouble(symbol,SYMBOL_TRADE_TICK_SIZE);
   return size > 0 ? size : SymbolInfoDouble(symbol,SYMBOL_POINT);
}

double NormalPrice(string symbol, double value) {
   double tick = TickSize(symbol);
   int digits = (int)SymbolInfoInteger(symbol,SYMBOL_DIGITS);
   return tick > 0 ? NormalizeDouble(MathRound(value/tick)*tick,digits) : NormalizeDouble(value,digits);
}

bool LotAllowed(double lot, double minimum, double maximum, double step) {
   if(step <= 0 || lot < minimum-0.00000001 || lot > maximum+0.00000001) return false;
   double units = lot / step;
   return MathAbs(units - MathRound(units)) < 0.00000001;
}

bool TradingAllowed() {
   return TerminalInfoInteger(TERMINAL_TRADE_ALLOWED)
      && MQLInfoInteger(MQL_TRADE_ALLOWED)
      && AccountInfoInteger(ACCOUNT_TRADE_ALLOWED)
      && AccountInfoInteger(ACCOUNT_TRADE_EXPERT);
}

// Uses the broker's own profit calculation, so TP means USD 1 at 0.01 lot on this symbol.
bool DollarTarget(string symbol, bool buy, double openPrice, double &target) {
   double tick = TickSize(symbol);
   double probe = buy ? openPrice+tick : openPrice-tick;
   double oneTickProfit = 0;
   if(tick <= 0 || probe <= 0) return false;
   if(!OrderCalcProfit(buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL,symbol,FIXED_LOT,openPrice,probe,oneTickProfit) || oneTickProfit <= 0) return false;
   target = NormalPrice(symbol,TargetPrice(buy,openPrice,tick,oneTickProfit,PROFIT_TARGET_USD));
   return target > 0 && (buy ? target > openPrice : target < openPrice);
}

string Http(string method, string path, string body, int &code) {
   char data[], result[];
   string headers = "x-ap-key: " + ConnectKey + "\r\nContent-Type: application/json\r\n";
   string responseHeaders;
   if(body != "") {
      int length = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
      if(length > 0) ArrayResize(data, length-1);
   }
   for(int attempt=0; attempt<3; attempt++) {
      ResetLastError();
      ulong started = GetTickCount64();
      code = WebRequest(method, baseUrl+path, headers, MathMax(3000,RequestTimeoutMs), data, result, responseHeaders);
      if(code != -1) { netFailures=0; lastContact=TimeLocal(); return CharArrayToString(result, 0, -1, CP_UTF8); }
      int error = GetLastError();
      if(error == 4014) { lastStatus = "Add "+baseUrl+" to Tools > Options > Expert Advisors > Allow WebRequest"; return ""; }
      if(!QuickFailure(GetTickCount64()-started)) break;
      if(attempt < 2) Sleep(300);
   }
   netFailures++;
   if(netFailures >= 3) lastStatus = "Cannot reach "+baseUrl+" - check internet and Allow WebRequest list";
   return "";
}

string JsonEscape(string value) {
   StringReplace(value, "\\", "\\\\");
   StringReplace(value, "\"", "\\\"");
   StringReplace(value, "\r", " ");
   StringReplace(value, "\n", " ");
   StringReplace(value, "\t", " ");
   return value;
}

void QueueReport(string id, bool ok, string ticket, double price, string error) {
   string body = "{\"id\":\"" + id + "\",\"ok\":" + (ok ? "true" : "false");
   if(ok) body += ",\"ticket\":\""+ticket+"\",\"price\":"+DoubleToString(price,8);
   else body += ",\"error\":\""+JsonEscape(StringSubstr(error,0,180))+"\"";
   int count = ArraySize(reportBodies);
   ArrayResize(reportBodies, count+1);
   reportBodies[count] = body+"}";
}

void FlushReport() {
   int count = ArraySize(reportBodies);
   if(count == 0) return;
   int code;
   Http("POST", "/api/public/mt5/report", reportBodies[0], code);
   if(code != 200) return; // Retry next timer, never repeat the entry.
   for(int i=1; i<count; i++) reportBodies[i-1] = reportBodies[i];
   ArrayResize(reportBodies, count-1);
}

string OrderMarker(string id) {
   return "AP4."+IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN))+"."+id;
}

bool ValidId(string id) {
   if(StringLen(id) != 36) return false;
   for(int i=0; i<36; i++) {
      ushort ch = StringGetCharacter(id,i);
      if(i==8 || i==13 || i==18 || i==23) { if(ch!=45) return false; }
      else if(!((ch>=48 && ch<=57) || (ch>=97 && ch<=102))) return false;
   }
   return true;
}

bool KnownMarket(string market) {
   return market=="XAUUSD" || market=="EURUSD" || market=="GBPUSD"
      || market=="USDJPY" || market=="USDCHF" || market=="BTCUSD";
}

void Fail(string id, string why) { QueueReport(id,false,"",0,why); lastStatus = "Entry skipped: "+why; }

// One app notification = one 0.01 market, limit or stop order, TP USD 1 and no SL.
void Execute(string id, string market, string direction, double signalEntry, long validUntil) {
   if(!ValidId(id) || !KnownMarket(market) || (direction!="BUY" && direction!="SELL") || signalEntry<=0 || validUntil<=0) {
      lastStatus = "Invalid order response"; return;
   }
   if((datetime)validUntil <= TimeCurrent()) { Fail(id,"Signal expired before entry"); return; }
   string marker = OrderMarker(id);
   if(GlobalVariableCheck(marker)) { QueueReport(id,false,"",0,"Already handled by this EA"); return; }
   string symbol = Resolve(market);
   if(symbol=="") { Fail(id,"Broker symbol not found for "+market); return; }
   if(!TradingAllowed()) { Fail(id,"Enable Algo Trading"); return; }
   if(!LotAllowed(FIXED_LOT,SymbolInfoDouble(symbol,SYMBOL_VOLUME_MIN),SymbolInfoDouble(symbol,SYMBOL_VOLUME_MAX),SymbolInfoDouble(symbol,SYMBOL_VOLUME_STEP))) {
      Fail(id,"Broker does not support 0.01 lot on "+symbol+"; no larger lot will be used"); return;
   }
   // Netting merges same-symbol trades, including manual ones. Never merge.
   if(AccountInfoInteger(ACCOUNT_MARGIN_MODE)!=ACCOUNT_MARGIN_MODE_RETAIL_HEDGING && PositionSelect(symbol)) {
      Fail(id,"Existing netting position on "+symbol+"; entry skipped to avoid merging trades"); return;
   }
   MqlTick tick;
   if(!SymbolInfoTick(symbol,tick) || tick.ask<=0 || tick.bid<=0) { Fail(id,"No live broker quote for "+symbol); return; }
   int mine=0;
   for(int p=PositionsTotal()-1; p>=0; p--)
      if(PositionGetTicket(p)>0 && IsOurPosition() && PositionGetString(POSITION_SYMBOL)==symbol) mine++;
   if(mine >= MaxTradesPerPair) { Fail(id,"Max "+IntegerToString(MaxTradesPerPair)+" bot trades open on "+symbol); return; }
   if(!trade.SetTypeFillingBySymbol(symbol)) { Fail(id,"Unsupported filling mode"); return; }

   bool buy = direction=="BUY";
   double current = buy ? tick.ask : tick.bid;
   double entry = NormalPrice(symbol,signalEntry);
   int mode = EntryMode(buy,current,entry,TickSize(symbol));
   if(mode < 0) { Fail(id,"Invalid broker quote or signal entry"); return; }
   double takeProfit = 0;
   if(!DollarTarget(symbol,buy,mode==0 ? current : entry,takeProfit)) {
      Fail(id,"Broker could not calculate a USD 1 TP for "+symbol); return;
   }

   // Reserve before sending so this notification is never repeated after a restart.
   if(GlobalVariableSet(marker,(double)TimeLocal())==0) { Fail(id,"Cannot save duplicate-prevention marker"); return; }
   GlobalVariablesFlush();
   string comment = COMMENT_PREFIX+"1 "+market+" "+StringSubstr(id,0,8);
   bool sent = false;
   if(mode==0) sent = buy
      ? trade.Buy(FIXED_LOT,symbol,0,0,takeProfit,comment)
      : trade.Sell(FIXED_LOT,symbol,0,0,takeProfit,comment);
   else if(mode==1) sent = buy
      ? trade.BuyLimit(FIXED_LOT,entry,symbol,0,takeProfit,ORDER_TIME_SPECIFIED,(datetime)validUntil,comment)
      : trade.SellLimit(FIXED_LOT,entry,symbol,0,takeProfit,ORDER_TIME_SPECIFIED,(datetime)validUntil,comment);
   else sent = buy
      ? trade.BuyStop(FIXED_LOT,entry,symbol,0,takeProfit,ORDER_TIME_SPECIFIED,(datetime)validUntil,comment)
      : trade.SellStop(FIXED_LOT,entry,symbol,0,takeProfit,ORDER_TIME_SPECIFIED,(datetime)validUntil,comment);
   uint retcode = trade.ResultRetcode();
   if(sent && (retcode==TRADE_RETCODE_DONE || retcode==TRADE_RETCODE_DONE_PARTIAL || retcode==TRADE_RETCODE_PLACED)) {
      double price = trade.ResultPrice();
      if(price<=0) price = mode==0 ? current : entry;
      QueueReport(id,true,IntegerToString((long)trade.ResultOrder()),price,"");
      lastStatus = direction+" "+symbol+" 0.01 "+(mode==0 ? "market" : mode==1 ? "limit" : "stop")+" order placed; TP USD 1, no SL, loss close USD 2";
   } else {
      Fail(id,"Order rejected: "+trade.ResultRetcodeDescription()+" ("+IntegerToString((int)retcode)+")");
   }
}

// Net result of an open position: floating profit + swap + commission / fees already charged.
double NetProfit(ulong identifier, double floating, double swap) {
   double net = floating + swap;
   if(!HistorySelectByPosition(identifier)) return net;
   int count = HistoryDealsTotal();
   for(int i=0; i<count; i++) {
      ulong deal = HistoryDealGetTicket(i);
      if(deal==0) continue;
      net += HistoryDealGetDouble(deal,DEAL_COMMISSION)+HistoryDealGetDouble(deal,DEAL_FEE);
   }
   return net;
}

int openCount = 0;
double openNet = 0;
void ClosePositions() {
   int n=0; double sum=0;
   for(int i=PositionsTotal()-1; i>=0; i--) {
      ulong ticket = PositionGetTicket(i);
      if(ticket==0 || !IsOurPosition()) continue;
      string symbol = PositionGetString(POSITION_SYMBOL);
      double net = NetProfit((ulong)PositionGetInteger(POSITION_IDENTIFIER),PositionGetDouble(POSITION_PROFIT),PositionGetDouble(POSITION_SWAP));
      if(!ShouldClose(net)) { n++; sum+=net; continue; }
      if(!TradingAllowed()) { lastStatus="Enable Algo Trading - a trade is waiting to close"; n++; sum+=net; continue; }
      trade.SetTypeFillingBySymbol(symbol);
      if(trade.PositionClose(ticket)) lastStatus = "Closed "+symbol+" at "+(net>=0?"+":"-")+"USD "+DoubleToString(MathAbs(net),2);
      else { lastStatus = "Close failed on "+symbol+": "+trade.ResultRetcodeDescription(); n++; sum+=net; }
   }
   openCount=n; openNet=sum;
}

void Poll() {
   if(!TradingAllowed()) { lastStatus="Enable Algo Trading"; return; }
   int code;
   string response = Http("GET","/api/public/mt5/poll?v=3","",code);
   if(code==401) { lastStatus="Key rejected - generate a new key in app"; return; }
   if(code!=200) { if(code>0) lastStatus="App error "+IntegerToString(code); return; }
   StringTrimLeft(response); StringTrimRight(response);
   if(response=="NONE") { if(StringFind(lastStatus,"Starting")==0) lastStatus="Connected - waiting for the next app signal"; return; }
   string fields[];
   int count = StringSplit(response,'|',fields);
   // id|market|direction|lot|signal_entry|valid_until_unix - lot is ignored: always 0.01.
   if(count==6) Execute(fields[0],fields[1],fields[2],StringToDouble(fields[4]),StringToInteger(fields[5]));
   else lastStatus="Unexpected app response - update the deployed app for Bridge v23";
}

// Display only: which pairs the owner switched on in the app. The app decides what is queued.
void RefreshAutoInfo() {
   static ulong last = 0;
   ulong now = GetTickCount64();
   if(last!=0 && now-last < 60000) return;
   last = now;
   int code; string r = Http("GET","/api/public/mt5/settings","",code);
   if(code!=200) return;
   StringTrimLeft(r); StringTrimRight(r);
   string f[];
   if(StringSplit(r,'|',f) < 1) return;
   autoInfo = f[0]=="1" ? "ON: "+(ArraySize(f)>1 ? f[1] : "") : "OFF - Take entry now only";
}

int OnInit() {
   // USD cent accounts (USC) are NOT USD accounts. Refuse rather than
   // silently interpreting one cent or another currency as one dollar.
   if(AccountInfoString(ACCOUNT_CURRENCY)!="USD") {
      Alert("AurumPulse v23 requires a USD account for its USD 1 TP / USD 2 loss close. Account currency: ",AccountInfoString(ACCOUNT_CURRENCY));
      return INIT_PARAMETERS_INCORRECT;
   }
   if(StringLen(ConnectKey)!=51 || StringSubstr(ConnectKey,0,3)!="ap_") {
      Alert("Paste your connect key from AurumPulse > Connect MT5 into Inputs.");
      return INIT_PARAMETERS_INCORRECT;
   }
   baseUrl = AppUrl;
   StringTrimLeft(baseUrl); StringTrimRight(baseUrl);
   while(StringLen(baseUrl)>0 && StringSubstr(baseUrl,StringLen(baseUrl)-1)=="/") baseUrl=StringSubstr(baseUrl,0,StringLen(baseUrl)-1);
   if(StringFind(baseUrl,"https://")!=0) { Alert("Use the HTTPS app address."); return INIT_PARAMETERS_INCORRECT; }
   trade.SetExpertMagicNumber(BRIDGE_MAGIC);
   trade.SetDeviationInPoints(50);
   trade.SetAsyncMode(false);
   if(!EventSetTimer(1)) return INIT_FAILED;
   lastStatus="Starting - contacting "+baseUrl;
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { EventKillTimer(); Comment(""); }
void OnTick() { ClosePositions(); }
void OnTimer() {
   ClosePositions();
   static ulong lastPoll = 0;
   ulong now = GetTickCount64();
   if(now-lastPoll >= (ulong)MathMax(1,PollSeconds)*1000) {
      lastPoll=now;
      FlushReport();
      ClosePositions();
      Poll();           // a new order comes only from a new app notification
      ClosePositions();
      RefreshAutoInfo();
      ClosePositions();
   }
   Comment("AurumPulse Bridge v23 - signal-price market/limit/stop | 0.01 lot | TP USD 1 | no SL | loss close USD 2",
      "\nStatus: ",lastStatus,
      "\nApp: ",baseUrl," | last contact ",(lastContact>0?TimeToString(lastContact,TIME_SECONDS):"none yet - add this address to Allow WebRequest"),
      "\nAuto Trade ",autoInfo,
      "\nOpen bot trades: ",IntegerToString(openCount)," | floating USD ",DoubleToString(openNet,2));
}
