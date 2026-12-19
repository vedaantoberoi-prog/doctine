"""Synthetic test patterns only. Run from repo root with numpy and pydicom 3."""
import numpy as np, struct, io
from pathlib import Path
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, CTImageStorage, MRImageStorage, DigitalXRayImageStorageForPresentation, SegmentationStorage
from pydicom import dcmwrite
root=Path('../phantoms')
def ds(**kw):
 d=Dataset()
 for k,v in kw.items():setattr(d,k,v)
 return d
def encode(d):
 f=io.BytesIO()
 d.file_meta=FileMetaDataset()
 d.file_meta.TransferSyntaxUID=ExplicitVRLittleEndian
 dcmwrite(f,d,enforce_file_format=True)
 return f.getvalue()
for mod,uid,num in [('CT',CTImageStorage,48),('MR',MRImageStorage,16),('DX',DigitalXRayImageStorageForPresentation,1)]:
 folder=root/mod
 folder.mkdir(parents=True,exist_ok=True)
 seed='2.25.44353534.'+str(num)+'.'
 def base(m,cl,id):
  return ds(PatientID='SYNTHETIC',PatientName='Phantom',Modality=m,SOPClassUID=cl,SOPInstanceUID=seed+str(id),SeriesInstanceUID=seed+('901' if m=='SEG' else '900'),StudyInstanceUID=seed+'999',FrameOfReferenceUID=seed+'998',Rows=96,Columns=96,PhotometricInterpretation='MONOCHROME2',SamplesPerPixel=1,PixelRepresentation=0,BitsStored=16,BitsAllocated=16,HighBit=15)
 y,x=np.mgrid[-48:48,-48:48]
 ori=[1,0,0,0,1,0]
 seg=base('SEG',SegmentationStorage,800)
 seg.SegmentSequence=[ds(SegmentNumber=1,SegmentLabel='Synthetic sphere',SegmentAlgorithmType='MANUAL')]
 seg.SegmentationType='BINARY'
 seg.BitsStored=seg.BitsAllocated=1
 seg.HighBit=0
 seg.SharedFunctionalGroupsSequence=[ds(PlaneOrientationSequence=[ds(ImageOrientationPatient=ori)],PixelMeasuresSequence=[ds(PixelSpacing=[1,1],SliceThickness=2)])]
 frames=[];masks=[];files=[]
 for i in range(num):
  z=2*(i-num//2)
  d=base(mod,uid,i+1)
  d.ImageOrientationPatient=ori
  d.ImagePositionPatient=[0,0,i*2]
  d.PixelSpacing=[1,1];d.InstanceNumber=i+1
  r=(x/39)**2+(y/32)**2+(z/42)**2
  mask=((x-15)**2+(y+5)**2+z*z)<9**2
  image=np.where(r<1,260,0)
  image[(r>.88)&(r<1)]=430
  image[((abs(x)-15)**2+(y+5)**2<13**2)&(r<.8)]=95
  image[(x*x+(y-15)**2<36)&(r<.8)]=950
  image[mask]=690
  d.WindowCenter=450;d.WindowWidth=900
  if mod=='CT':d.RescaleIntercept=-1000;d.RescaleSlope=1;d.WindowCenter=-550
  d.PixelData=image.astype('<u2').tobytes()
  files.append(encode(d))
  (folder/f'{num-i:03}.dcm').write_bytes(files[-1])
  if mask.any():
   masks.append(mask)
   frames.append(ds(SegmentIdentificationSequence=[ds(ReferencedSegmentNumber=1)],PlanePositionSequence=[ds(ImagePositionPatient=d.ImagePositionPatient)],DerivationImageSequence=[ds(SourceImageSequence=[ds(ReferencedSOPInstanceUID=d.SOPInstanceUID,ReferencedSOPClassUID=uid,SpatialLocationsPreserved='YES')])]))
 seg.NumberOfFrames=len(frames);seg.PerFrameFunctionalGroupsSequence=frames
 seg.PixelData=np.packbits(np.array(masks),bitorder='little').tobytes()
 files.append(encode(seg))
 (folder/'seg.dcm').write_bytes(files[-1])
 if mod=='CT':
  Path('public/dicom/phantom.bin').write_bytes(b''.join(struct.pack('<I',len(f))+f for f in files))
  frames[0].PlanePositionSequence[0].ImagePositionPatient=[10,0,40]
  (root/'shifted.dcm').write_bytes(encode(seg))
