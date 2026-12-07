from pathlib import Path
from PIL import Image,ImageOps,ImageDraw
from pypdf import PdfReader
base=Path('tmp/pdfs/bancada')
for prefix in ['relatorio','acessos']:
 files=sorted(base.glob(prefix+'-*.png'))
 for start in range(0,len(files),12):
  selected=files[start:start+12]; sheet=Image.new('RGB',(1200,1400),'#d7ddd8');d=ImageDraw.Draw(sheet)
  for i,file in enumerate(selected):
   im=Image.open(file).convert('RGB');im.thumbnail((290,325))
   x=(i%4)*300+(300-im.width)//2;y=(i//4)*465+30
   sheet.paste(im,(x,y));d.text(((i%4)*300+12,(i//4)*465+12),file.stem,fill='black')
  sheet.save(base/f'{prefix}-contato-{start//12+1}.jpg')
for name in ['relatorio-bancada-permissoes-26-subsistemas.pdf','acessos-privados-390-usuarios.pdf']:
 r=PdfReader('output/pdf/'+name)
 lengths=[len((p.extract_text() or '').strip()) for p in r.pages]
 assert all(x>80 for x in lengths), 'Página vazia'
 print(name,len(r.pages),'páginas; texto presente em todas')
