"""Execute the exit rule from the delivered v22 MQL5 source.

This does not replace compiling the full EA in MetaEditor or a broker demo test.
Run: python3 src/test/bridge-v22-rules.test.py
"""
import pathlib
import re
import subprocess
import tempfile
import unittest

SOURCE = (pathlib.Path(__file__).resolve().parents[1] / 'mt5/AurumPulse_Bridge_EA_v22.mq5').read_text()


class V22Rules(unittest.TestCase):
    def test_exit_at_one_profit_two_loss(self):
        consts = re.findall(r'const double (?:PROFIT_TARGET_USD|LOSS_LIMIT_USD) = [^;]+;', SOURCE)
        rule = re.search(r'bool ShouldClose\([^}]+\}', SOURCE)
        self.assertEqual(len(consts), 2)
        assert rule is not None
        program = '#include <cassert>\n' + '\n'.join(consts) + '\n' + rule.group() + '''
int main(){
 assert(ShouldClose(1.00)); assert(ShouldClose(1.40)); assert(!ShouldClose(0.99));
 assert(ShouldClose(-2.00)); assert(ShouldClose(-2.60)); assert(!ShouldClose(-1.99));
 assert(!ShouldClose(0));
}'''
        with tempfile.TemporaryDirectory() as d:
            src = pathlib.Path(d) / 'a.cpp'
            src.write_text(program)
            subprocess.run(['g++', str(src), '-o', f'{d}/a'], check=True)
            subprocess.run([f'{d}/a'], check=True)

    def test_fixed_lot_without_sl_tp(self):
        self.assertIn('const double FIXED_LOT = 0.01;', SOURCE)
        self.assertIn('trade.Buy(FIXED_LOT,symbol,0,0,0,comment)', SOURCE)
        self.assertIn('trade.Sell(FIXED_LOT,symbol,0,0,0,comment)', SOURCE)
        self.assertEqual(len(re.findall(r'trade\.(?:Buy|Sell)\(', SOURCE)), 2)
        self.assertNotIn('PositionModify', SOURCE)

    def test_single_bridge_address(self):
        self.assertIn('input string AppUrl = "https://aurumpulsefx.netlify.app";', SOURCE)
        self.assertNotIn('lovable.app', SOURCE)


if __name__ == '__main__':
    unittest.main()
