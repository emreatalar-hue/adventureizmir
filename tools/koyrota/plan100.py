import json,math
import os
L=json.load(open('lunch.json')) if os.path.exists('lunch.json') else {}
def tm(m):m=round(m);return f"{m//60:02d}:{m%60:02d}"
def breaks_at(cum,ex):
    """for each 100-km mark, nearest waypoint index (excluding indices in ex)"""
    out={}
    tot=cum[-1]
    for mk in range(100,int(tot)+1,100):
        j=min(range(1,len(cum)),key=lambda j:abs(cum[j]-mk))
        if j in ex:continue
        out[j]=out.get(j,0)+10
    return out
def schedule(names,legs,li,dep=540,lunchAt=780,endAt=1020,fixed=None,slackPre=None,slackPost=None,preNote=None,postNote=None,whole=False):
    """names: waypoint names (0=start, -1=end). fixed: {j:(min,note)} extra stops (fuel, gezi). preNote/postNote: artan sürenin
    satır notu ({m} = dakika); verilmezse "serbest zaman"/"ikindi molası".
    whole=True (yeni rotalar): saat çizelgesi tam dakikayla kurulur (bacak süresi round(km*0.6)); yuvarlama tek yerde
    yapıldığı için satırdaki saat aralığı, nottaki dakika ve varış birbirini tutar; artan süre satırında aralık hep gösterilir.
    returns rows info"""
    n=len(names);cum=[0]
    for l in legs:cum.append(cum[-1]+l)
    fixed=fixed or {}
    br=breaks_at(cum,{li,n-1})
    dwell=[0]*n;note=['']*n
    for j,m in br.items():
        # sabit durak (gezi/yakıt) 100 km molasını da kapsar: süre en az 10 dk, notta mola dahil olduğu yazılır
        if j in fixed: note[j]=fixed[j][1]+(' (10 dk mola dahil)' if fixed[j][0]>=20 else ' + mola'); dwell[j]=max(10,fixed[j][0])
        else: dwell[j]+=m; note[j]=f'{m} dk mola'
    for j,(m,t) in fixed.items():
        if j not in br: dwell[j]+=m; note[j]=t
    def run(start,a,b):
        t=start;arr={};dep_={}
        for j in range(a+1,b+1):
            t+=round(legs[j-1]*0.6) if whole else legs[j-1]*0.6;arr[j]=t
            if j<b: t+=dwell[j]
            dep_[j]=t
        return arr,dep_,t
    # pre lunch
    _,_,tA=run(dep,0,li)
    pre=lunchAt-tA
    pj=None
    if pre>=10 and li>1:
        pj=slackPre if slackPre is not None else max(range(1,li),key=lambda j:(cum[j]>0, -abs(j-li/2)))
        dwell[pj]+=pre;note[pj]=(note[pj]+' · ' if note[pj] else '')+(preNote or 'serbest zaman {m} dk (gezi, kahve)').format(m=round(pre))
    arr1,dep1,tA=run(dep,0,li)
    ls=max(tA,lunchAt) if li>1 or pre<10 else tA
    if pre>=10 and li==1: ls=lunchAt
    le=ls+60
    _,_,tE=run(le,li,n-1)
    post=endAt-tE;qj=None
    if post>=10 and n-1-li>1:
        cands=list(range(li+1,n-1))
        qj=slackPost if slackPost is not None else cands[len(cands)//2]
        dwell[qj]+=post;note[qj]=(note[qj]+' · ' if note[qj] else '')+(postNote or 'ikindi molası {m} dk (çay, fotoğraf)').format(m=round(post))
    arr2,dep2,tE=run(le,li,n-1)
    rows=[[tm(dep),names[0],'start','Çıkış']]
    for j in range(1,li):
        t=tm(arr1[j])+(('–'+tm(dep1[j])) if dwell[j]>=20 or (whole and j==pj) else '')
        rows.append([t,names[j],'',note[j]])
    rows.append([tm(ls)+'–'+tm(le),names[li],'lunch',('Varış '+tm(tA)+' · ' if tA<ls-1 and li==1 else '')+'Öğle yemeği, 1 saat'])
    for j in range(li+1,n-1):
        t=tm(arr2[j])+(('–'+tm(dep2[j])) if dwell[j]>=20 or (whole and j==qj) else '')
        rows.append([t,names[j],'',note[j]])
    rows.append([tm(tE),names[-1],'end','Varış'+(f' · {tm(endAt)} hedefinden {round(tE-endAt)} dk geç' if tE>endAt+2 else '')])
    return dict(rows=rows,arr=round(tE),late=max(0,round(tE-endAt)),tA=round(tA),pre=round(lunchAt-run(dep,0,li)[2]) ,cum=cum)
# Uzun tur kademeleri (Emre'nin kuralı, 2026-12-20): sığan tur 09:00→17:00; sığmazsa 08:00→18:00, o da sığmazsa 07:00→19:00.
# Erken çıkışta artan süre serbest zaman / ikindi molası olur. Öğle yemeği her kademede 13:00 (1 saat).
TIERS=((540,1020),(480,1080),(420,1140))
def pick_dep(names,legs,li,lunchAt=780,**kw):
    """late==0 ve öğleye 13:00'e kadar varılan ilk kademe: (dep, endAt, schedule sonucu); hiçbiri sığmazsa None"""
    for dep,endAt in TIERS:
        s=schedule(names,legs,li,dep=dep,lunchAt=lunchAt,endAt=endAt,**kw)
        if s['late']==0 and s['tA']<=lunchAt:
            return dep,endAt,s
    return None
if __name__=='__main__':
    R=json.load(open('r50f_osrm.json'))
    lateN=0;moved=0
    for r in R:
        names=[p[0] for p in r['pts']];legs=r['legs'];n=len(names)
        names[0]='İzmir · Forum Bornova';names[-1]='İzmir · Forum Bornova'
        cands=[j for j in range(1,n-1) if r['pts'][j][0] in L]
        oli=r['plan']['li'];okey=r['plan']['lunchKey']
        def cost(j):
            cum=sum(legs[:j]);pre=cum*0.6+10*int(cum//100);post=sum(legs[j:])*0.6+10*int(sum(legs[j:])//100)
            return (max(0,pre-240)+max(0,post-180), 0 if j==oli else 1, abs(pre-200))
        best=min(cands+[oli],key=cost)
        if best!=oli:moved+=1
        key=okey if best==oli else r['pts'][best][0]
        s=schedule(names,legs,best)
        r['plan']=dict(rows=s['rows'],arr=s['arr'],late=s['late'],li=best,lunchKey=key)
        r['min']=round(r['km']*0.6)
        if s['late']:lateN+=1;print('late',r['no'],s['late'])
    print('moved',moved,'late',lateN)
    json.dump(R,open('r50f.json','w'),ensure_ascii=False)
    print(json.dumps(R[0]['plan'],ensure_ascii=False)[:900])
    print(json.dumps(R[20]['plan'],ensure_ascii=False)[:900])
