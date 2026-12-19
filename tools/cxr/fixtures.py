import numpy as np,zipfile,io,os
from PIL import Image
from pydicom.dataset import FileDataset,FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian,DigitalXRayImageStorageForPresentation,generate_uid,MRImageStorage,CTImageStorage
def stack(name,arrays,mod,part):
 study,series,frame=[generate_uid() for _ in range(3)]
 os.makedirs('../'+name,exist_ok=True)
 for i,arr in enumerate(arrays):
  meta=FileMetaDataset();meta.TransferSyntaxUID=ExplicitVRLittleEndian
  d=FileDataset(None,{},file_meta=meta,preamble=b'\0'*128)
  d.SOPClassUID={'DX':DigitalXRayImageStorageForPresentation,'MR':MRImageStorage,'CT':CTImageStorage}[mod]
  d.StudyInstanceUID=study;d.SeriesInstanceUID=series;d.SOPInstanceUID=generate_uid()
  d.BodyPartExamined=part;d.PatientID='RESEARCH'
  d.Modality=mod;d.PhotometricInterpretation='MONOCHROME2';d.BitsStored=16;d.BitsAllocated=16;d.HighBit=15;d.PixelRepresentation=1;d.SamplesPerPixel=1
  d.ImageOrientationPatient=[1,0,0,0,1,0];d.ImagePositionPatient=[0,0,i*3];d.PixelSpacing=[1,1];d.FrameOfReferenceUID=frame
  if mod=='MR':d.SeriesDescription='T1 POST';d.ContrastBolusAgent='TEST'
  if mod=='CT':d.RescaleSlope=1;d.RescaleIntercept=0;d.RescaleType='HU';d.ImageType=['ORIGINAL','PRIMARY','AXIAL'];d.SeriesDescription='HEAD WITHOUT CONTRAST'
  d.Rows,d.Columns=arr.shape;d.PixelData=arr.astype('<i2').tobytes()
  d.save_as('../%s/%03d.dcm'%(name,i),enforce_file_format=True)
if __name__=='__main__':
 a=zipfile.ZipFile('../fa.zip')
 for i,n in enumerate([x for x in a.namelist() if '/test/images/' in x and x.endswith('.png')][:24]):
  im=np.asarray(Image.open(io.BytesIO(a.read(n))).convert('L'))
  stack('fx%d'%i,[im],'DX','EXTREMITY')
  Image.open(io.BytesIO(a.read(n.replace('/images/','/masks/')))).convert('L').save('../fxmask%d.png'%i)
 print(im.shape)
 stack('mrt',[np.load('../mr%d.npz'%i)['a'] for i in range(5)],'MR','BRAIN')
 x=np.zeros((5,128,128));x[2:4,30:50,60:80]=3000;x[0,15,15]=3100
 stack('metal',x,'CT','ARM')
