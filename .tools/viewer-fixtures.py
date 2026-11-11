from pathlib import Path
from PIL import Image
import shutil
import sys
root = Path(__file__).resolve().parent.parent
media = Path(sys.argv[1]).resolve()
if not media.is_relative_to(root / "test-data") or media.exists():
    raise SystemExit("Choose a new viewer fixture directory inside this checkout's test-data.")
folder = media / "Photos O'Neil 空间"
folder.mkdir(parents=True, exist_ok=True)
shutil.copyfile(root / 'demo/portraits/001.jpg', folder / 'Portrait 01.jpg')
image = Image.open(root / 'demo/portraits/002.jpg')
image.save(folder / 'Portrait 02.png')
image.save(folder / 'Portrait 03.webp')
(folder / 'reference.eps').write_text('%!PS-Adobe-3.0 EPSF-3.0\n%%EOF\n')
(folder / 'broken.jpg').write_text('Invalid image fixture')
batch = folder / 'Batch'
batch.mkdir(exist_ok=True)
for i in range(65):
    shutil.copyfile(root / 'demo/portraits/001.jpg', batch / f'Photo {i:03}.jpg')
race = media / "Decode race"
race.mkdir()
Image.new("RGB", (4600, 3200), (186, 28, 56)).save(race / "A.jpg")
Image.new("RGB", (4200, 3000), (37, 105, 160)).save(race / "B.png")
print(str(folder))
