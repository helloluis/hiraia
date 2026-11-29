#!/usr/bin/env python3
"""Author tiny, non-teaching offline CI fixtures. No published pack is an input.
Requires Pillow only to regenerate the committed deterministic PNG/WebP pictures.
The application and hosted tests consume the committed files, not this generator.
"""
from pathlib import Path
import hashlib, io, json, zipfile
from PIL import Image, ImageDraw
ROOT = Path(__file__).resolve().parents[1] / 'test/fixtures/offline-synthetic'
COHORT, SAMPLES = ROOT/'cohort', ROOT/'samples'
def put(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data if isinstance(data,bytes) else (json.dumps(data,ensure_ascii=False,indent=2)+'\n').encode())
def sha(data):return hashlib.sha256(data).hexdigest()
def pdf(label):
    text=('BT /F1 14 Tf 36 760 Td ('+label+') Tj 0 -24 Td (SYNTHETIC TEST ONLY - no teaching content) Tj ET').encode()
    objects=[b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',b'<< /Length '+str(len(text)).encode()+b' >>\nstream\n'+text+b'\nendstream']
    data=b'%PDF-1.4\n';offsets=[0]
    for n,o in enumerate(objects,1):offsets.append(len(data));data+=str(n).encode()+b' 0 obj\n'+o+b'\nendobj\n'
    start=len(data);data+=b'xref\n0 6\n0000000000 65535 f \n'+b''.join(f'{n:010} 00000 n \n'.encode() for n in offsets[1:]);return data+f'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n'.encode()
P='http://schemas.openxmlformats.org/presentationml/2006/main';A='http://schemas.openxmlformats.org/drawingml/2006/main';R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
shapes=[]
for n in range(3):
    im=Image.new('RGB',(320,180),'#f5ecd6');d=ImageDraw.Draw(im);d.text((12,12),'SYNTHETIC TEST ONLY',fill='#1c3b2e');d.rectangle((30+n*20,50,150+n*20,140),outline='#2f6360',width=4)
    png=io.BytesIO();im.save(png,format='PNG');webp=io.BytesIO();im.save(webp,format='WEBP',lossless=True)
    shapes.append((png.getvalue(),webp.getvalue()))
def deck():
    out=io.BytesIO()
    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
        def part(name,text):
            info=zipfile.ZipInfo(name,(2026,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;z.writestr(info,text.encode() if isinstance(text,str) else text)
        part('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'+''.join(f'<Override PartName="/ppt/slides/slide{n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' for n in range(1,13))+'</Types>')
        part('_rels/.rels',f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/officeDocument" Target="ppt/presentation.xml"/></Relationships>')
        part('ppt/presentation.xml',f'<p:presentation xmlns:p="{P}" xmlns:r="{R}"><p:sldIdLst>'+''.join(f'<p:sldId id="{255+n}" r:id="rId{n}"/>' for n in range(1,13))+'</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>')
        part('ppt/_rels/presentation.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+''.join(f'<Relationship Id="rId{n}" Type="{R}/slide" Target="slides/slide{n}.xml"/>' for n in range(1,13))+'</Relationships>')
        for n in range(1,13):
            index=(n-1)%3;slug=f'synthetic-shape-{index}'
            part(f'ppt/slides/slide{n}.xml',f'<p:sld xmlns:p="{P}" xmlns:a="{A}" xmlns:r="{R}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:pic><p:nvPicPr><p:cNvPr id="2" name="illustration {slug}" descr="Synthetic rectangle fixture"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld></p:sld>')
            part(f'ppt/slides/_rels/slide{n}.xml.rels',f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/image" Target="../media/synthetic-{index}.png"/></Relationships>')
        for i,(png,_) in enumerate(shapes):part(f'ppt/media/synthetic-{i}.png',png)
    return out.getvalue()
phases=['activating_prior_knowledge','lesson_purpose','developing_understanding','generalization','evaluating_learning']
small='Synthetic fixture text. No teaching claim.'
long=('Synthetic interruption/resume fixture paragraph. No teaching content. '*35).strip()
for subject,prefix,base,library in [('science','sci26','packs','science-bow-2026'),('mathematics','math26','packs-math','mathematics-bow-2026')]:
    id=f'{prefix}-g5-t2-w10';title=f'Synthetic offline {subject} fixture'
    guide=dict(bigIdea=small,whyItMatters=small,background=[dict(heading='Synthetic heading '+str(i),paragraphs=[small],refIds=[]) for i in range(2)],prerequisites=[dict(idea=small,quickCheck=small,ifMissing=small)],vocabulary=[dict(term='Fixture '+str(i),filipino=None,meaning=small,example=small) for i in range(3)],misconceptions=[dict(belief=small,whyLearnersThinkIt=small,correctIdea=small,howToAddress=small) for i in range(2)],studentQuestions=[dict(question=small,answer=small) for i in range(3)],localExamples=[dict(example=small,connection=small) for i in range(2)],materials=[],preparation=[small],safety=[small],sources=[dict(refId='synthetic',locator='test',usedFor='test only')])
    days=[dict(day=n,title=f'Synthetic day {n}',competencyIds=['synthetic-test'],objective=small,minutes=45,materials=[],flow=[dict(phase=p,minutes=9,teacher=long,learners=small,slideIds=['d0s1']) for p in phases],expectedObservations=[small],check=dict(question=small,answer=small,why=small),support=small,extension=small,longerPeriod=small) for n in range(1,6)]
    slides=[dict(id=f'd0s{n}',day=0,kind='concept',title=f'Synthetic test slide {n}',lines=['SYNTHETIC TEST ONLY','No teaching content'],choices=[],revealOf=None,correctChoice=None,image=dict(slug=f'synthetic-shape-{(n-1)%3}',alt='Synthetic rectangle fixture'),notes=small) for n in range(1,13)]
    pack=dict(schemaVersion=1,packId=id,curriculumVersion=library,curriculumDataRevision=1,learningAreaId=subject,grade='5',term=2,week=10,language='en',title=title,summary=small,competencies=[dict(id='synthetic-test',text=small,shortTitle='Synthetic test',weekFrom=10,weekTo=10,position=1,sourcePage=1)],timing=dict(sessions=5,minutesPerSession=45,basis='Synthetic fixture only'),guide=guide,days=days,assessment=[dict(id=f'q{n}',kind='short_answer',prompt=small,choices=[],correctChoice=None,answer=small,explanation=small,competencyId='synthetic-test') for n in range(1,5)],slides=slides,illustrations=[],sensitivity=[],provenance=dict(pipelineVersion='synthetic-test-v1',promptIds=[],models=[],generatedAt='2026-01-01T00:00:00Z',groundingFactIds=[],targetInputHash='synthetic',artCatalogCommit='synthetic'))
    source=COHORT/base/library/id/'en';put(source/'pack.json',pack);content=sha((source/'pack.json').read_bytes())
    review=dict(packId=id,language='en',contentSha256=content,autoChecks=dict(state='not_started',checkerVersion='synthetic',failures=[],warnings=['Synthetic fixture only'],at='2026-01-01T00:00:00Z'),modelCritique=dict(state='not_started',model=None,rounds=0,openIssues=[],resolvedIssues=0,at=None),teacherReview=None,expertReview=None,verbiage=None,publication='draft',publicationBy=None)
    put(source/'review.json',review)
    exports=[('plans',id+'-synthetic-plans.pdf',pdf('Synthetic plans')),('guide',id+'-synthetic-guide.pdf',pdf('Synthetic guide')),('slides',id+'-synthetic-slides.pptx',deck())];files=[]
    for kind,name,data in exports:put(SAMPLES/f'sample__{id}_en_{name}',data);files.append(dict(kind=kind,name=name,bytes=len(data),sha256=sha(data)))
    put(SAMPLES/f'sample__{id}_en_manifest.json',dict(packId=id,language='en',contentSha256=content,previews=12,files=files))
    for n in range(1,13):put(COHORT/base/'artifacts'/id/'en/previews'/f'thumb-{n:02d}.{ "webp" if subject=="science" else "png"}',shapes[(n-1)%3][1 if subject=='science' else 0])
    variant=lambda lang:dict(language=lang,status='draft' if lang=='en' else 'not_built',title=title if lang=='en' else None,viewable=lang=='en',files=files if lang=='en' else [],slideCount=12 if lang=='en' else None,illustratedSlides=12 if lang=='en' else None,review=None)
    index=dict(subject=subject,curriculumVersion=library,libraryVersion='synthetic-test-v1',reviewerView=True,counts=dict(targets=1,approved=0,draft=1,needsWork=0,failed=0,notBuilt=0),packs=[dict(packId=id,grade='5',term=2,week=10,topic=title,competencyIds=['synthetic-test'],status='draft',viewable=True,variants=dict(en=variant('en'),fil=variant('fil')))])
    put(SAMPLES/f'packs-index-{subject}.json',index)
files=sorted(p for p in ROOT.rglob('*') if p.is_file() and p.name!='SHA256SUMS')
put(ROOT/'SHA256SUMS',''.encode().join(f'{sha(p.read_bytes())}  {p.relative_to(ROOT)}\n'.encode() for p in files))
print(json.dumps(dict(files=len(files),bytes=sum(p.stat().st_size for p in files))))
