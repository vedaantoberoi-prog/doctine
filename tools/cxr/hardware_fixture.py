"""Bashar Shami, Bone Metal 3D Segmentation (CC BY 4.0), case 009."""
from fixtures import stack
import pydicom,pathlib,numpy as np,zipfile,gzip
def fixture(image,labels):
 for start,end,folder in [(0,24,'bonecontrol'),(38,62,'hardware')]:
  x=image[start:end]
  mask=labels[start:end]==2
  stack(folder,x,'CT','LEG')
  for i,f in enumerate(sorted(pathlib.Path('../'+folder).glob('*.dcm'))):
   ds=pydicom.dcmread(f)
   ds.PixelSpacing=[.601,.601];ds.ImagePositionPatient=[0,0,i*.800048828125]
   ds.SeriesDescription='BONE CT'
   ds.save_as(f)
  x.astype('<i2').tofile('../'+folder+'.raw')
  mask.astype('u1').tofile('../'+folder+'.mask')
if __name__=='__main__':
 z=zipfile.ZipFile('../Task_bone_metal_segmentation.zip')
 def read(n):
  return np.frombuffer(gzip.decompress(z.read('Task_bone_metal_segmentation/'+n)),dtype='<i2',offset=352).reshape(232,512,512)
 fixture(read('imagesTs/009.nii.gz'),read('labels/009.gz'))
