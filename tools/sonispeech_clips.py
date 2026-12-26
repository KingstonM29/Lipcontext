"""Convert extracted Cornell SoniSpeech silent sessions to Lipcontext clips.

Give paths like SoniSpeech_silent_train/session_008. Video and transcript only.
No audio, ultrasound or calibration input is needed.
"""
import argparse
import json
from pathlib import Path
import cv2
import mediapipe as mp
import numpy as np

MODEL = Path(__file__).resolve().parents[1]/"public/models/face.task"

def extract(folder,out):
    transcript=json.loads((folder/"transcript.json").read_text())
    entries=sorted(transcript.items(),key=lambda x:x[1]["start"])
    if not entries: raise ValueError("No transcript entries")
    video=cv2.VideoCapture(str(folder/"video.mp4"))
    fps=video.get(cv2.CAP_PROP_FPS)
    if not 29 <= fps <= 31: raise ValueError(f"Expected a 30 fps video in {folder}")
    tasks=mp.tasks.vision
    config=tasks.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL)),running_mode=tasks.RunningMode.VIDEO)
    clips=0
    frame=-1
    with tasks.FaceLandmarker.create_from_options(config) as tracker:
        for key,item in entries:
            split=key.split("_")[0]
            if split not in ("train","test") or not key.split("_")[-1].isdigit(): raise ValueError(key)
            name=f"soni-{split}-{int(key.split('_')[-1]):05d}"
            stop=item["end"]
            start=item["start"]
            images,anchors=[],[]
            # Work directly at the model's 25 Hz. Track every fourth frame,
            # then interpolate the crop, retaining all lip movement in the pixels.
            for i in range(round((stop-start)*25)):
                idx=round((start+i/25)*fps)
                while frame<idx:
                    if not video.grab(): raise ValueError("Video ended early")
                    frame+=1
                ok,rgb=video.retrieve()
                if not ok: raise ValueError(f"Missing video frame {frame}")
                rgb=cv2.resize(rgb,(768,432))
                images.append(cv2.cvtColor(rgb,cv2.COLOR_BGR2GRAY))
                if i%4: continue
                image=mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(rgb,cv2.COLOR_BGR2RGB))
                faces=tracker.detect_for_video(image,round(1000*frame/fps)).face_landmarks
                if not faces: continue
                def pair(a,b):
                    l,r=faces[0][a],faces[0][b]
                    return np.array([(l.x+r.x)*384,(l.y+r.y)*216])
                left,right=pair(33,133),pair(362,263)
                width=np.linalg.norm(right-left)
                if width<30: continue
                anchors.append([i,*pair(61,291),54.3/width,np.degrees(np.arctan2(*(right-left)[::-1]))])
            if len(anchors)<len(images)/8: raise ValueError(f"Lost face for {key}")
            times,*coords=np.array(anchors).T
            crops=[]
            for gray,(x,y,scale,angle) in zip(images,zip(*(np.interp(np.arange(len(images)),times,c) for c in coords))):
                m=cv2.getRotationMatrix2D((x,y),angle,scale)
                m[:,2]+=[44-x,44-y]
                crops.append(cv2.warpAffine(gray,m,(88,88)))
            (out/(name+".bin")).write_bytes(np.asarray(crops).tobytes())
            (out/(name+".json")).write_text(json.dumps(dict(id=name,text=item["transcript"],group="tune" if split=="train" else "test",times=[40*i for i in range(len(images))])))
            clips+=1
            if clips%10==0: print(folder.name,clips,flush=True)
    video.release()

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out",type=Path)
    parser.add_argument("folders",type=Path,nargs="+")
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    for folder in args.folders: extract(folder,args.out)
