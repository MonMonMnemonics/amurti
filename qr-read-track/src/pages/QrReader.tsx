import { Fragment, useEffect, useRef } from 'react';
import { BarcodeDetector } from 'barcode-detector/ponyfill';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import testModel from '../assets/nikola-marine.glb?url';

const VIEW_W = 640;
const VIEW_H = 480;

// UNIT ALREADY IN METRE
const DEFAULT_W = 10;
const DEFAULT_H = 10;

const CAMERA_FOV = 60;

const REAL_MOVEMENT_NOISE = 0.01;
const CAMERA_INTRINSIC_JITTER = 3;
const BUFFER_LOST_DETECTION_TIME = 500; // IN MILISECOND

class KalmanFilter {
    private readonly R: number;
    private readonly Q: number;
    private readonly A: number;
    private readonly C: number;
    private cov: number;
    private x: number;

    constructor(R = 3, Q = 0.01) {
        this.R = R; // MEASUREMENT NOISE
        this.Q = Q; // PROCESS NOISE
        this.A = 1;
        this.C = 1;
        this.cov = NaN;
        this.x = NaN;
    }

    filter(measurement: number) {
        if (isNaN(this.x)) {
            this.x = (1 / this.C) * measurement;
            this.cov = (1 / this.C) * this.R * (1 / this.C);
        } else {
            const predX = this.A * this.x;
            const predCov = this.A * this.cov * this.A + this.Q;
            const K = predCov * this.C * (1 / (this.C * predCov * this.C + this.R));

            this.x = predX + K * (measurement - this.C * predX);
            this.cov = predCov - K * this.C * predCov;
        }

        return this.x;
    }

    reset() {
        this.x = NaN;
        this.cov = NaN;
    }
}

const cornerFilter = [
    // BL
    {
        x: new KalmanFilter(REAL_MOVEMENT_NOISE, CAMERA_INTRINSIC_JITTER),
        y: new KalmanFilter(REAL_MOVEMENT_NOISE, CAMERA_INTRINSIC_JITTER),
    },
    // BR
    {
        x: new KalmanFilter(REAL_MOVEMENT_NOISE, CAMERA_INTRINSIC_JITTER),
        y: new KalmanFilter(REAL_MOVEMENT_NOISE, CAMERA_INTRINSIC_JITTER),
    },
    // TR
    {
        x: new KalmanFilter(REAL_MOVEMENT_NOISE, CAMERA_INTRINSIC_JITTER),
        y: new KalmanFilter(REAL_MOVEMENT_NOISE, CAMERA_INTRINSIC_JITTER),
    },
    // TL
    {
        x: new KalmanFilter(REAL_MOVEMENT_NOISE, CAMERA_INTRINSIC_JITTER),
        y: new KalmanFilter(REAL_MOVEMENT_NOISE, CAMERA_INTRINSIC_JITTER),
    }
]

function anchorToPaper(
        object: THREE.Object3D, 
        camera: THREE.PerspectiveCamera, 
        corners: [number, number][], // BL, BR, TR, TL
        realW: number, 
        realH: number, 
        imgW: number, 
        imgH: number) 
    {

    const fy = (imgH / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const fx = fy;
    const cx = imgW / 2, cy = imgH / 2;
    const p = corners.map(([u, v]) => [(u - cx) / fx, (v - cy) / fy]);

    // -------------------------- HECKBERT HOMOGRAPHY --------------------------
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    const det = dx1 * dy2 - dy1 * dx2;
    const g = (dx3 * dy2 - dy3 * dx2) / det;
    const h = (dx1 * dy3 - dy1 * dx3) / det;
    const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, c = x0;
    const d = y1 - y0 + g * y1, e = y3 - y0 + h * y3, f = y0;

    const c1 = new THREE.Vector3(a, d, g);
    const c2 = new THREE.Vector3(b, e, h);
    const c3 = new THREE.Vector3(c, f, 1);

    const h1 = c1.clone().divideScalar(realW);
    const h2 = c2.clone().divideScalar(realH);
    const h3 = c3.clone().addScaledVector(c1, 0.5).addScaledVector(c2, 0.5);

    let lambda = 1 / h1.length();
    if (h3.z * lambda < 0) lambda = -lambda;

    const r1 = h1.clone().multiplyScalar(lambda);
    const r2 = h2.clone().multiplyScalar(lambda);
    const t  = h3.clone().multiplyScalar(lambda);

    const z = new THREE.Vector3().crossVectors(r1, r2).normalize();
    const x = r1.clone().normalize();
    const y = new THREE.Vector3().crossVectors(z, x).normalize();

    // -------------------------- PROJECT TO THREE JS BASIS --------------------------
    const flip = (v: THREE.Vector3) => new THREE.Vector3(v.x, -v.y, -v.z);
    const X = flip(x), Y = flip(y), Z = flip(z), T = flip(t);

    const poseInCamera = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(T);

    camera.updateMatrixWorld(true);
    object.matrixAutoUpdate = false;
    object.matrix.copy(camera.matrixWorld).multiply(poseInCamera);
    object.matrixWorldNeedsUpdate = true;
}

function QRTracker() {
    const videoRef = useRef<HTMLVideoElement>(null);
    const overlayRef = useRef<HTMLCanvasElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const video = videoRef.current!;
        const overlay = overlayRef.current!;
        const canvas = canvasRef.current!;
        const loader = new GLTFLoader();

        const ctx = overlay.getContext('2d')!;
        const detector = new BarcodeDetector({ formats: ['qr_code'] });

        let stream: MediaStream | undefined;
        let raf = 0;
        let stopped = false;
        let busy = false;

        let lastDetectionTime: number = 0;

        // -------------------------- THREE JS SETUP --------------------------
        const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
        renderer.setPixelRatio(1);
        renderer.setSize(VIEW_W, VIEW_H, false);
        renderer.setClearColor(0x000000, 0);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(CAMERA_FOV, VIEW_W / VIEW_H, 0.01, 100);
        camera.position.set(0, 0, 0);

        scene.add(new THREE.AmbientLight(0xffffff, 0.8));
        const dir = new THREE.DirectionalLight(0xffffff, 1.5);
        dir.position.set(1, 2, 3);
        scene.add(dir);

        const anchor = new THREE.Group();
        scene.add(anchor);

        // -------------------------- CUBE TESTING --------------------------
        /*
        const size = 0.05;
        const boxGeo = new THREE.BoxGeometry(size, size, size);
        boxGeo.translate(0, 0, 0.02);
        const box = new THREE.Mesh(boxGeo, new THREE.MeshStandardMaterial({ color: 0xff5533 }));
        anchor.add(box);
        */

        loader.load(testModel, 
            (data) => {
                data.scene.scale.multiplyScalar(0.001);
                data.scene.position.set(0, 0, 0);
                data.scene.rotation.set(Math.PI / 2, 0, 0);

                anchor.add(data.scene);
            }, 
            (xhr) => console.log((xhr.loaded / xhr.total) * 100 + '% loaded'),
            (error) => console.error('An error happened:', error)
        );

        anchor.add(
            new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 0), 0.2, 0x3399ff)
        );

        async function tick() {
            if (stopped) return;

            if (!busy && video.readyState >= 2) {
                busy = true;
                try {
                    const w = video.videoWidth;
                    const h = video.videoHeight;

                    if (overlay.width !== w) overlay.width = w;
                    if (overlay.height !== h) overlay.height = h;

                    const codes = await detector.detect(video);
                    ctx.clearRect(0, 0, w, h);
                    ctx.lineWidth = Math.max(3, w / 200);

                    if (codes.length > 0) {
                        const pts = codes[0].cornerPoints.reverse().map((pt, idx) => ({
                            x: cornerFilter[idx].x.filter(pt.x),
                            y: cornerFilter[idx].x.filter(pt.y),
                        }));

                        ctx.strokeStyle = 'lime';
                        ctx.beginPath();
                        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
                        ctx.closePath();
                        ctx.stroke();

                        const qrVal = codes[0].rawValue.trim();

                        if (Number.isFinite(Number(qrVal)) && (qrVal.length % 2 == 0)) {
                            anchorToPaper(anchor, camera, pts.map(pt => [pt.x, pt.y]), Number(qrVal.slice(0, qrVal.length/2))/100, Number(qrVal.slice(qrVal.length/2))/100, VIEW_W, VIEW_H); 
                        } else {
                            anchorToPaper(anchor, camera, pts.map(pt => [pt.x, pt.y]), DEFAULT_W/100, DEFAULT_H/100, VIEW_W, VIEW_H); 
                        }
                        
                        anchor.visible = true;
                        lastDetectionTime = performance.now();
                    } else if (performance.now() - lastDetectionTime >= BUFFER_LOST_DETECTION_TIME) {
                        anchor.visible = false;
                        for (const filter of cornerFilter) {
                            filter.x.reset();
                            filter.y.reset();
                        }
                    }

                    renderer.render(scene, camera);
                } finally {
                    busy = false;
                }
            }

            raf = requestAnimationFrame(tick);
        };

        navigator.mediaDevices
            .getUserMedia({ 
                video: { 
                    facingMode: 'environment' ,
                    width: VIEW_W,
                    height: VIEW_H
                },
                audio: false
            }).then(async (s) => {
                if (stopped) return s.getTracks().forEach((t) => t.stop());
                stream = s;
                video.srcObject = s;
                await video.play();
                tick();
            }).catch((e) => console.log(e?.message ?? 'Camera error'));

        return () => {
            stopped = true;
            cancelAnimationFrame(raf);
            stream?.getTracks().forEach((t) => t.stop());
            renderer.dispose();
            //boxGeo.dispose();
        };
    }, []);

    return (
        <div>
            <div style={{ position: 'relative', display: 'inline-block', maxWidth: "100%" }}>
                <video ref={videoRef} muted playsInline style={{ display: 'block', maxWidth: '100%', height: 'auto' }} />
                <canvas
                    ref={overlayRef}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                />
                <canvas
                    ref={canvasRef}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                />
            </div>
        </div>
    );
}

export default function QrReader() {
    return (
        <Fragment>
            <section id='center'>
                <QRTracker/>
            </section>

            <section id='spacer'></section>
        </Fragment>
    )
}
