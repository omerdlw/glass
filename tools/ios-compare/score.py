import sys,json
from PIL import Image, ImageFilter, ImageChops, ImageDraw
import numpy as np
ios=Image.open('../probe/ios.png').convert('RGB')
clips={'c':(13,473,134,134),'p':(193,493,104,62)}
shapes={'c':(7,7,120,120,60),'p':(7,7,90,48,24)}
ref={k:ios.crop((x*3,y*3,(x+w)*3,(y+h)*3)) for k,(x,y,w,h) in clips.items()}
def mask(k):
    x,y,w,h,r=shapes[k]; W,H=clips[k][2]*3,clips[k][3]*3
    m=Image.new('L',(W,H),0); ImageDraw.Draw(m).rounded_rectangle([x*3,y*3,(x+w)*3,(y+h)*3],r*3,fill=255); return np.array(m)>0
masks={k:mask(k) for k in clips}
def score(path,k):
    a=ref[k].filter(ImageFilter.GaussianBlur(4)); b=Image.open(path).convert('RGB').resize(ref[k].size).filter(ImageFilter.GaussianBlur(4))
    A=np.array(a,float);B=np.array(b,float);mk=masks[k]
    A=A-A[mk].mean(axis=0);B=B-B[mk].mean(axis=0)
    d=np.abs(A-B).mean(axis=2)
    return d[mk].mean()
d=sys.argv[1]; n=int(sys.argv[2]); V=json.load(open(sys.argv[3]))
rows=[]
for i in range(n):
    c=score(f'{d}/c{i}.png','c'); p=score(f'{d}/p{i}.png','p'); rows.append((c+p,c,p,V[i]))
for r in sorted(rows,key=lambda r:r[0])[:int(sys.argv[4]) if len(sys.argv)>4 else 8]: print(f"{r[0]:6.2f} c={r[1]:5.2f} p={r[2]:5.2f} {json.dumps(r[3])}")
print("worst",max(r[0] for r in rows))
