"""M2 acceptance: win/tie/loss must match HenryRLee/PokerHandEvaluator (pip install phevaluator).

cargo run --release --bin dump_showdowns > out/showdowns.txt
python verify/check_phevaluator.py < out/showdowns.txt
"""
import sys

from phevaluator import evaluate_omaha_cards

checked = wrong = 0
for line in sys.stdin:
    *cards, sign = map(int, line.split())
    board = cards[8:]
    # phevaluator ranks run the other way: smaller is stronger.
    a = evaluate_omaha_cards(*board, *cards[:4])
    b = evaluate_omaha_cards(*board, *cards[4:8])
    checked += 1
    wrong += ((b > a) - (b < a)) != sign
print(f"{checked} showdowns, {wrong} mismatches")
sys.exit(1 if wrong or not checked else 0)
