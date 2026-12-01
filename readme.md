# Amurti

Proof of concept for lean js AR product visualiziation with python 2d image to 3d object local AI generator.

Amurti = no-form in sanskirt, shadow in old javanesse

- qr-read-track

  vite-react-ts frontend for 4 things:

  - Reading qr code
  - Detecting qr corners
  - Calculate normal plane based on the 4 corners
  - Project 3d object into the corners

  QR code generator page: embed QR "correct" size in the QR code

  Editing page: can translate, rotate, scale 3d object and save data. Steps:
  
  - Put the real object above a qr code
  - Take photo button disabled unless qr code detected
  - After taking photo, load glb 3d object
  - user can translate, rotate, or scale 3d object to fit the real object
  - save data

- python backend
  
  should be able to generate 3d object in glb formate based on 2d image(s) using locally runnable SF3D (stable fast 3D)