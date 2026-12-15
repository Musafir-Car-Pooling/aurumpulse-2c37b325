"""Execute Bridge v23's portable entry-price, TP and exit rules.

This does not replace compiling the EA in MetaEditor or testing broker execution.
Run: python3 src/test/bridge-v23-rules.test.py
"""
import pathlib
import re
import subprocess
import tempfile
import unittest

SOURCE = (pathlib.Path(__file__).resolve().parents[1] / 'mt5/AurumPulse_Bridge_EA_v23.mq5').read_text()


class V23Rules(unittest.TestCase):
    def test_market_limit_stop_tp_and_loss_rules(self):
        functions = [
            re.search(r'int EntryMode\([^}]+\}', SOURCE),
            re.search(r'double TargetPrice\([^}]+\}', SOURCE),
            re.search(r'bool ShouldClose\([^}]+\}', SOURCE),
        ]
        self.assertTrue(all(functions))
        constants = re.findall(r'const double (?:FIXED_LOT|PROFIT_TARGET_USD|LOSS_LIMIT_USD) = [^;]+;', SOURCE)
        program = '#include <cassert>\n#include <cmath>\n#define MathAbs std::abs\n#define MathCeil std::ceil\n' + '\n'.join(constants + [f.group() for f in functions if f]) + '''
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
 assert(ShouldClose(-2.00)); assert(ShouldClose(-2.20)); assert(!ShouldClose(-1.99));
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
        self.assertIn('/api/public/mt5/poll?v=3', SOURCE)

    def test_single_bridge_address(self):
        self.assertIn('input string AppUrl = "https://apfxbot.netlify.app";', SOURCE)
        self.assertNotIn('lovable.app', SOURCE)


if __name__ == '__main__':
    unittest.main()
