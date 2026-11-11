from pathlib import Path
from PIL import Image
import random
root = Path(__file__).resolve().parents[1] / 'test-data' / 'cpu-milestone' / 'images'
root.mkdir(parents=True, exist_ok=True)
random.seed(12900)
for i in range(48):
    image = Image.frombytes('RGB', (2048, 2560), random.randbytes(2048 * 2560 * 3))
    image.save(root / f'CPU fixture {i:03}.jpg', quality=90)
print('Created 48 deterministic 2048×2560 JPEG fixtures.')
