import json,math,sys
sys.path.insert(0,'/home/claude/adv')
import os;os.chdir('/home/claude/adv')
from plan100 import schedule
D=json.load(open('/tmp/D.json'))
exec(open('yk_enc.py').read());ENC={l.split('\t')[0]:l.split('\t')[1] for l in json.loads(raw).split('\n')}
exec(open('yk_b.py').read());B=json.loads(json.loads(raw))
CMP={l.split('|',1)[0]:json.loads(l.split('|',1)[1]) for l in open('yk_cmp.txt').read().strip().split('\n')}
def dec(s,p):
  pts=[];i=la=lo=0
  while i<len(s):
    v=[]
    for k in range(2):
      r=sh=0
      while True:
        b=ord(s[i])-63;i+=1;r|=(b&31)<<sh;sh+=5
        if b<32:break
      v.append(~(r>>1) if r&1 else r>>1)
    la+=v[0];lo+=v[1];pts.append([lo/p,la/p])
  return pts
FB=['İzmir · Forum Bornova',38.4497,27.2116]
RT=[
 dict(id='yk01',t='2026-12-08',name='Tire–Kaplan–Birgi köy yolları',lunch='Birgi',dest='Birgi',
  note="Torbalı'dan Kaplan ve Peşrefli köylerine, Bademli üzerinden Birgi'ye; dönüş Zeytinova ve Yukarıkızılca köy yollarıyla. Baştan sona asfalt.",
  pts=[FB,['Torbalı',38.1573,27.3627],['Kaplan',38.0696,27.7232],['Tire',38.0886,27.7353],['Peşrefli',38.0991,27.8524],['Bademli',38.0636,28.0576],['Birgi',38.2542,28.0647],['Ödemiş',38.2286,27.9722],['Zeytinova',38.2036,27.7298],['Bayındır',38.2186,27.6483],['Yukarıkızılca',38.3868,27.4957],['Kemalpaşa',38.4262,27.4177],FB]),
 dict(id='yk02',t='2026-12-13',name='Urla–Seferihisar bağ köyleri',lunch='Seferihisar',dest='Sığacık',
  note="Urla'nın bağ köyleri Barbaros ve Zeytineli'den Sığacık'a; dönüş Orhanlı ve Gödence köy yollarıyla Menderes'e. Tamamı asfalt.",
  pts=[FB,['Güzelbahçe',38.3706,26.8906],['Urla',38.3236,26.7647],['Barbaros',38.3225,26.5806],['Zeytineli',38.2407,26.5048],['Sığacık',38.1957,26.7853],['Seferihisar',38.1975,26.8389],['Orhanlı',38.1655,26.95],['Gödence',38.2679,26.9175],['Menderes',38.2533,27.1339],FB]),
 dict(id='yk03',t='2026-12-18',name='Şirince, Çamlık ve Kirazlı köyleri',lunch='Koçarlı',dest='Şirince',
  note="Belevi'den Şirince'ye, Çamlık ve Kirazlı köyleri üzerinden Söke'ye; Koçarlı'da öğle yemeği, Germencik üzerinden dönüş. Şirince yolunda ≈2 km toprak bölüm var, gerisi asfalt.",
  pts=[FB,['Torbalı',38.1573,27.3627],['Belevi',37.9886,27.4686],['Şirince',37.9444,27.4317],['Selçuk',37.9508,27.3681],['Çamlık',37.8861,27.3816],['Kirazlı',37.8293,27.3696],['Söke',37.7485,27.4106],['Koçarlı',37.7608,27.7044],['Germencik',37.8705,27.6051],['Torbalı',38.1573,27.3627],FB]),
 dict(id='yk04',t='2026-12-23',name='Gediz bağ köyleri ve Marmara Gölü',lunch='Sardes',dest='Marmara Gölü',
  note="Turgutlu'dan Urganlı'nın bağ köylerine, Sardes'ten Marmara Gölü kıyısına; dönüş Saruhanlı ovası ve Manisa üzerinden. Tamamı asfalt.",
  pts=[FB,['Kemalpaşa',38.4262,27.4177],['Turgutlu',38.4986,27.7078],['Urganlı',38.5222,27.8371],['Sardes',38.4882,28.0403],['Marmara Gölü',38.6216,28.0303],['Gölmarmara',38.7141,27.915],['Saruhanlı',38.7327,27.565],['Manisa',38.6191,27.4289],FB]),
 dict(id='yk05',t='2026-12-28',name='Bakırçay köyleri: Zeytindağ ve Göçbeyli',lunch='Kınık',dest='Göçbeyli',
  note="Aliağa'dan Yenişakran ve Zeytindağ köylerine, Bergama'dan Göçbeyli'ye; Kınık'ta öğle yemeği, Soma–Akhisar üzerinden dönüş. Asfalt ağırlıklı.",
  pts=[FB,['Menemen',38.6097,27.0697],['Aliağa',38.7996,26.9707],['Yenişakran',38.8875,27.0675],['Zeytindağ',38.967,27.0724],['Bergama',39.1214,27.1799],['Göçbeyli',39.2098,27.3935],['Kınık',39.087,27.383],['Soma',39.1856,27.605],['Akhisar',38.9184,27.8403],['Manisa',38.6191,27.4289],FB]),
 dict(id='yk06',t='2027-01-02',name='Büyük Menderes köyleri: Atça ve Yenipazar',lunch='Nazilli',dest='Beydağ',
  note="Germencik ve Aydın'dan Sultanhisar, Atça ve Yenipazar'ın incir köylerine; Nazilli'de öğle yemeği, dönüş Beydağ ve Ödemiş üzerinden farklı yoldan. Asfalt ağırlıklı.",
  pts=[FB,['Torbalı',38.1573,27.3627],['Germencik',37.8705,27.6051],['Aydın',37.845,27.8396],['Sultanhisar',37.8878,28.1531],['Atça',37.887,28.22],['Yenipazar',37.8238,28.1957],['Nazilli',37.915,28.32],['Beydağ',38.0839,28.2103],['Ödemiş',38.2286,27.9722],['Bayındır',38.2186,27.6483],FB]),
]
LEGS=dict(yk01=[46,43,4,11,27,44,9,30,11,59,10,23],yk02=[34,14,20,14,65,6,18,32,31,33],yk03=[46,32,28,8,9,8,19,35,22,48,46],yk04=[25,33,18,22,28,24,54,21,32],yk05=[36,26,15,12,23,24,16,24,41,52,32],yk06=[46,48,22,31,7,11,21,40,29,35,71])
TW=dict(yk01=78,yk02=106,yk03=79,yk04=52,yk05=47,yk06=53)
NEWPOI=[('Çakırağa Konağı','ChIJEf_m6eH6uBQRjrfucmqCahs',4.6,2004,'🏠','Tarihi konak / müze',[28.0657,38.2562]),
 ('Tire Kent Müzesi','ChIJeS3XxKs8uRQRqKp05NypBhk',4.7,1203,'🖼','Müze',[27.7323,38.0885]),
 ('Sığacık Kalesi ve Sanat Sokağı','ChIJh0Zt6qKNuxQR4AHoYkP3BdM',4.7,1864,'🏰','Kale',[26.7861,38.1935]),
 ('Teos Antik Kenti','ChIJUyT7mrqMuxQR4XBIFVyGnqo',4.1,3461,'🏛','Antik kent / ören yeri',[26.7833,38.1796]),
 ('Sardes Antik Kenti','ChIJo6L7LUdRuBQRlgZXLDcbm60',4.7,5429,'🏛','Antik kent / ören yeri',[28.0403,38.4883]),
 ('Nysa Antik Kenti','ChIJz4Po2onPuBQRzMTPW-kHn5g',4.7,1668,'🏛','Antik kent / ören yeri',[28.1453,37.9034]),
 ('Bergama Akropol (Pergamon)','ChIJA50aoZD4uRQRFRtp8SsklPw',4.7,4058,'🏛','Antik kent / ören yeri',[27.1861,39.1313])]
pool={}
for r in D['routes']:
  for p in r.get('poi',[]):pool.setdefault(p['id'],{k:p[k] for k in ('n','id','r','c','ic','cat','p','sun') if k in p})
for n,i,ra,c,ic,cat,p in NEWPOI:
  same=[k for k,v in pool.items() if v['n']==n or (abs(v['p'][0]-p[0])<.003 and abs(v['p'][1]-p[1])<.003)]
  if same:continue
  pool[i]=dict(n=n,id=i,r=ra,c=c,ic=ic,cat=cat,p=p,sun='')
def dk(a,b):return 111.2*math.hypot(a[1]-b[1],(a[0]-b[0])*math.cos(math.radians(a[1])))
def sev(c):return 9 if c>=95 else 8 if (71<=c<=77 or c in(85,86)) else 6 if (61<=c<=67 or 80<=c<=82) else 5 if c>=51 else 4 if c>=45 else 3 if c==3 else 2 if c>=1 else 1
out=[]
for k,r in enumerate(RT):
  id=r['id'];legs=LEGS[id];assert len(legs)==len(r['pts'])-1,id;km=sum(legs)
  Y6=json.load(open('yk6.json'))
  g=dec(B[id]['g'],1e5) if id=='yk04' else dec(Y6['g'],1e4) if id=='yk06' else dec(ENC[id],1e4)
  geo=[]
  for p in g:
    q=[round(p[0],3),round(p[1],3)]
    if not geo or geo[-1]!=q:geo.append(q)
  cum=[0]
  for i in range(1,len(g)):cum.append(cum[-1]+dk(g[i],g[i-1]))
  sc_=km/cum[-1]
  ov=0
  for i in range(len(geo)):
    for j in range(0,max(0,i-40)):
      if dk(geo[i],geo[j])<0.06:ov+=0.35;break
  C=dict(CMP[id]);
  if id=='yk06':C.update(wx=Y6['wx'],el=Y6['el'],useg=[],unp=0)
  e0=C['el'];n0=len(e0)-1
  el=[round(e0[min(n0,int(d*n0/km))]+(e0[min(n0,int(d*n0/km)+1)]-e0[min(n0,int(d*n0/km))])*(d*n0/km-int(d*n0/km))) for d in range(km+1)]
  C['wx']=[C['wx'][0]]*5+C['wx'][:5]
  up=sum(max(0,el[i]-el[i-1]) for i in range(1,len(el)));mx=max(el);mxi=el.index(mx)
  steep=max((abs(el[i]-el[i-3])/30 for i in range(3,len(el))),default=0)
  names=[p[0] for p in r['pts']];li=names.index(r['lunch'],1)
  s=schedule(names,legs,li,slackPre=dict(yk02=2,yk05=5,yk06=3).get(id),slackPost=dict(yk06=9).get(id))
  diff=min(5,max(1,round((up/1000)*0.6+C['unp']/15+TW[id]/60)))
  pois=[]
  for p in pool.values():
    ds=[dk(p['p'],q) for q in g];i=min(range(len(ds)),key=ds.__getitem__)
    if ds[i]<=2.0:pois.append(dict(p,km=round(cum[i]*sc_),off=round(ds[i],1)))
  # one entry per name, keep first along route
  seen=set();pp=[]
  for p in sorted(pois,key=lambda x:x['km']):
    if p['n'] in seen:continue
    seen.add(p['n']);pp.append({k:p[k] for k in ('n','id','r','c','ic','cat','km','off','p','sun')})
  o=dict(id=id,name=r['name'],pts=r['pts'],km=km,min=round(km*0.6),legs=legs,ov=round(ov),wx=C['wx'],geo=geo,tag='Köy',dest=r['dest'],note=r['note'],
    plan=dict(rows=s['rows'],arr=s['arr'],late=s['late'],li=li,lunchKey=r['lunch']),
    el=el,up=round(up),emax=round(mx),emaxkm=mxi,steep=round(steep,1),tw=TW[id],unp=C['unp'],useg=C['useg'],diff=diff,t=r['t'],poi=pp[:8])
  out.append(o)
  print(id,km,len(geo),'ov',round(ov),'up',round(up),'max',mx,'diff',diff,'arr',s['arr'],'late',s['late'],'poi',[p['n'] for p in pp][:8])
  for row in s['rows']:print('   ',row)
json.dump(out,open('yk/routes.json','w'),ensure_ascii=False)
