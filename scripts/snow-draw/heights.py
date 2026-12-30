"""Land height on about 500 m squares and the coastline, for the UK and Ireland, for v3/snow-draw.html. Run once from the top of the repository."""
import numpy as np,io,requests,json,gzip,os,time
from PIL import Image
from scipy import ndimage as nd
from contourpy import contour_generator
from concurrent.futures import ThreadPoolExecutor
LON0,LAT0,DX,DY,NX,NY=-10.8,60.95,.0075,.005,1720,2240
LON=LON0+DX*np.arange(NX); LAT=LAT0-DY*np.arange(NY); z=10; n=2**z
tx=lambda lo:(lo+180)/360*n; ty=lambda la:(1-np.arcsinh(np.tan(np.radians(la)))/np.pi)/2*n
x0,x1,y0,y1=int(tx(LON[0]-.02)),int(tx(LON[-1]+.02)),int(ty(LAT[0]+.02)),int(ty(LAT[-1]-.02)); S=requests.Session(); S.mount('https://',requests.adapters.HTTPAdapter(pool_maxsize=32,max_retries=3))
def f(q):
    b=S.get(f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{q[0]}/{q[1]}.png',timeout=60); b.raise_for_status(); a=np.asarray(Image.open(io.BytesIO(b.content)).convert('RGB')).astype('f4'); return q,a[...,0]*256+a[...,1]+a[...,2]/256-32768
t=time.time(); big=np.zeros(((y1-y0+1)*256,(x1-x0+1)*256),'f4')
with ThreadPoolExecutor(32) as ex:
    for (a,b),v in ex.map(f,[(a,b) for a in range(x0,x1+1) for b in range(y0,y1+1)]): big[(b-y0)*256:(b-y0+1)*256,(a-x0)*256:(a-x0+1)*256]=v
print('tiles',big.shape,round(time.time()-t),flush=True)
lab,k=nd.label(big<=.3); sz=np.bincount(lab.ravel()); sz[0]=0; edge=np.unique(np.r_[lab[0],lab[-1],lab[:,0],lab[:,-1]]); keep=np.zeros(len(sz),bool); keep[edge]=sz[edge]>20000; sea=keep[lab]; del lab
sx=lambda lo:(tx(lo)-x0)*256; sy=lambda la:(ty(la)-y0)*256
C=np.pad(np.maximum(big,0).astype('f8').cumsum(0).cumsum(1),((1,0),(1,0)))
a0=np.round(sx(LON-DX/2)).astype(int);a1=np.round(sx(LON+DX/2)).astype(int);b0=np.round(sy(LAT+DY/2)).astype(int);b1=np.round(sy(LAT-DY/2)).astype(int)
g=lambda j,i:C[np.ix_(j,i)]; H=(g(b1,a1)-g(b0,a1)-g(b1,a0)+g(b0,a0))/np.outer(b1-b0,a1-a0); del C
D='v3/data/snow-draw/'; os.makedirs(D,exist_ok=True); q=np.clip(np.round(H/5),0,255).astype('u1'); open(D+'height.bin.gz','wb').write(gzip.compress(q.tobytes(),9,mtime=0)); print('height',H.max().round(),os.path.getsize(D+'height.bin.gz'),round(time.time()-t),flush=True)
F=np.pad(nd.gaussian_filter((~sea).astype('f4'),1.2),1); iv=lambda py:np.degrees(np.arctan(np.sinh(np.pi*(1-2*(py/256+y0)/n)))); il=lambda px:(px/256+x0)/n*360-180
def simp(p,e=1.0):
    keep=np.zeros(len(p),bool); keep[[0,-1]]=1; st=[(0,len(p)-1)]
    while st:
        a,b=st.pop()
        if b-a<2: continue
        d=p[b]-p[a]; L=np.hypot(*d); w=p[a+1:b]-p[a]; h=np.abs(d[0]*w[:,1]-d[1]*w[:,0])/L if L>1e-9 else np.hypot(w[:,0],w[:,1]); i=h.argmax()
        if h[i]>e: keep[a+1+i]=1; st+=[(a,a+1+i),(a+1+i,b)]
    return p[keep]
R=[]
for P,O in zip(*contour_generator(z=F,fill_type='OuterOffset').filled(.5,2)):
    for a,b in zip(O,O[1:]):
        r=P[a:b]
        if abs(np.dot(r[:-1,0],r[1:,1])-np.dot(r[1:,0],r[:-1,1]))/2<150: continue
        s=simp(r)-.5; R.append(np.round(np.c_[il(s[:,0]),iv(s[:,1])],3 if len(r)<0 else 4).ravel().tolist())
json.dump({'grid':[LON0,LAT0,DX,DY,NX,NY],'metres':5,'rings':R},open(D+'coast.json','w'),separators=(',',':')); print('coast',len(R),sum(map(len,R))//2,os.path.getsize(D+'coast.json'),round(time.time()-t))
