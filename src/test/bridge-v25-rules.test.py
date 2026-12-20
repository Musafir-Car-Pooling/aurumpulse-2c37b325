"""Execute Bridge v25's portable entry-price, TP and exit rules.

This does not replace compiling the EA in MetaEditor or testing broker execution.
Run: python3 src/test/bridge-v25-rules.test.py
"""
import pathlib
import re
import subprocess
import tempfile
import unittest

SOURCE = (pathlib.Path(__file__).resolve().parents[1] / 'mt5/AurumPulse_Bridge_EA_v25.mq5').read_text()


class V23Rules(unittest.TestCase):
    def test_market_limit_stop_tp_and_loss_rules(self):
        functions = [
            re.search(r'int EntryMode\([^}]+\}', SOURCE),
            re.search(r'double TargetPrice\([^}]+\}', SOURCE),
            re.search(r'bool ShouldClose\([^}]+\}', SOURCE),
            re.search(r'bool SpreadOk\([^}]+\}', SOURCE),
            re.search(r'bool CandleOk\([^}]+\}', SOURCE),
            re.search(r'int PauseSeconds\([^}]+\}', SOURCE),
            re.search(r'double PerTickProfit\([^}]+\}', SOURCE),
            re.search(r'bool ReportDue\([^}]+\}', SOURCE),
        ]
        self.assertTrue(all(functions))
        constants = re.findall(r'const double (?:FIXED_LOT|PROFIT_TARGET_USD|LOSS_LIMIT_USD) = [^;]+;', SOURCE)
        program = '#include <cassert>\n#include <cmath>\ntypedef unsigned long long ulong;\n#define MathAbs std::abs\n#define MathCeil std::ceil\n' + '\n'.join(constants + [f.group() for f in functions if f]) + '''
int main(){
 assert(FIXED_LOT == 0.01);
 // Same quote = market; nearer side = Limit; opposite side = Stop.
 assert(EntryMode(true,4000.00,4000.00,0.01)==0);
 assert(EntryMode(true,4000.00,3999.00,0.01)==1);
 assert(EntryMode(true,4000.00,4001.00,0.01)==2);
 assert(EntryMode(false,4000.00,4001.00,0.01)==1);
 assert(EntryMode(false,4000.00,3999.00,0.01)==2);
 // One tick earns USD 0.10, so a USD 1 target is ten ticks away.
 assert(TargetPrice(true,4000.00,0.01,0.10,1.00)==4000.10);
 assert(TargetPrice(false,4000.00,0.01,0.10,1.00)==3999.90);
 assert(TargetPrice(true,4000.00,0.01,0.03,1.00)>4000.33);
 assert(ShouldClose(1.00)); assert(ShouldClose(1.20)); assert(!ShouldClose(0.99));
 // Scalper filters: spread cap, 1-minute candle must agree, pauses after losses.
 assert(SpreadOk(4000.30,4000.00,0.50)); assert(!SpreadOk(4000.60,4000.00,0.50)); assert(!SpreadOk(0,0,0.50));
 assert(CandleOk(true,4000,4001)); assert(!CandleOk(true,4001,4000)); assert(CandleOk(false,4001,4000)); assert(!CandleOk(false,4000,4001));
 assert(PauseSeconds(0,3,3,15)==0); assert(PauseSeconds(1,3,3,15)==180); assert(PauseSeconds(2,3,3,15)==180); assert(PauseSeconds(3,3,3,15)==900);
 // Exness-style gold: 1000 ticks of 0.001 earn USD 1.00 at 0.01 lot, so one tick is USD 0.001 and TP is USD 1 away.
 assert(TargetPrice(true,4000.000,0.001,PerTickProfit(1.00,1000),1.00)>4000.999 && TargetPrice(true,4000.000,0.001,PerTickProfit(1.00,1000),1.00)<4001.002);
 assert(ShouldClose(-2.00)); assert(ShouldClose(-2.20)); assert(!ShouldClose(-1.99));
 // Dashboard report: at once when the open trades change, every 10s while one is open, never more than one per 5s.
 assert(ReportDue(true,true,5000,10000)); assert(!ReportDue(true,true,4000,10000));
 assert(!ReportDue(false,true,9000,10000)); assert(ReportDue(false,true,10000,10000)); assert(!ReportDue(false,false,600000,10000));
}'''
        with tempfile.TemporaryDirectory() as folder:
            src = pathlib.Path(folder) / 'rules.cpp'
            src.write_text(program)
            subprocess.run(['g++', str(src), '-o', f'{folder}/rules'], check=True)
            subprocess.run([f'{folder}/rules'], check=True)

    def test_orders_have_fixed_lot_tp_and_no_sl(self):
        self.assertIn('trade.Buy(FIXED_LOT,symbol,0,0,takeProfit,comment)', SOURCE)
        self.assertIn('trade.Sell(FIXED_LOT,symbol,0,0,takeProfit,comment)', SOURCE)
        self.assertIn('trade.BuyLimit(FIXED_LOT,entry,symbol,0,takeProfit', SOURCE)
        self.assertIn('trade.SellLimit(FIXED_LOT,entry,symbol,0,takeProfit', SOURCE)
        self.assertIn('trade.BuyStop(FIXED_LOT,entry,symbol,0,takeProfit', SOURCE)
        self.assertIn('trade.SellStop(FIXED_LOT,entry,symbol,0,takeProfit', SOURCE)
        self.assertIn('OrderCalcProfit', SOURCE)
        self.assertNotIn('PositionModify', SOURCE)
        self.assertIn('/api/public/mt5/poll?v=5', SOURCE)

    def test_single_bridge_address(self):
        self.assertEqual(SOURCE.count('https://'), 2)  # the default address and the HTTPS check only

    def test_scalper_follows_app_signal_without_sl(self):
        self.assertIn('/api/public/mt5/signal?market=XAUUSD&v=4', SOURCE)
        self.assertIn('trade.Buy(FIXED_LOT,symbol,0,0,takeProfit,comment) : trade.Sell(FIXED_LOT,symbol,0,0,takeProfit,comment)', SOURCE)
        self.assertNotIn('Broker could not calculate a USD 1 TP', SOURCE)
        self.assertNotIn('iMA(', SOURCE)  # no local indicators: direction comes from the app



class DashboardRules(unittest.TestCase):
    def test_reports_and_closes_only_bot_positions(self):
        report = re.search(r'void ReportPositions\(\).*?\n}', SOURCE, re.S).group()
        close = re.search(r'void CloseFromApp\(.*?\n}', SOURCE, re.S).group()
        self.assertIn('!IsOurPosition()) continue', report)
        self.assertIn('/api/public/mt5/positions', report)
        self.assertIn('!PositionSelectByTicket(ticket) || !IsOurPosition()', close)
        self.assertIn('trade.PositionClose(ticket)', close)
        self.assertIn('CloseFromApp(StringSubstr(response,6))', SOURCE)


if __name__ == '__main__':
    unittest.main()
