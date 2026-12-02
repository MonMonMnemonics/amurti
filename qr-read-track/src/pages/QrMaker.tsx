import { useMemo, useState } from 'react';
import QRCode from 'qrcode';

type EC = 'L' | 'M' | 'Q' | 'H';

export default function QrMaker() {
    const [sizeCm, setSizeCm] = useState(5);
    const [ec, setEc] = useState<EC>("M");
    const [quiet, setQuiet] = useState(4);
    const [copies, setCopies] = useState(1);

    const qr = useMemo(() => {
        try {
            const q = QRCode.create(Math.round(sizeCm).toString() + Math.round(sizeCm).toString(), { errorCorrectionLevel: ec });
            return { n: q.modules.size, data: q.modules.data as Uint8Array };
        } catch {
            return null;
        }
    }, [sizeCm, ec]);

    const total = qr ? qr.n + quiet * 2 : 0;
    const moduleMm = qr ? (sizeCm * 10) / qr.n : 0;
    const quietCm = (moduleMm * quiet) / 10;
    const totalCm = sizeCm + quietCm * 2;

    const pathD = useMemo(() => {
        if (!qr) return '';
        
        let d = "";
        for (let y = 0; y < qr.n; y++) {
            for (let x = 0; x < qr.n; x++) {
                if (qr.data[y * qr.n + x]) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
            }
        }
        return d;
    }, [qr, quiet]);

    const downloadSvg = () => {
        if (!qr) return;

        const svg = 
            `<svg xmlns='http://www.w3.org/2000/svg' width='${totalCm}cm' height='${totalCm}cm'
            viewBox="0 0 ${total} ${total}" shape-rendering='crispEdges'>
            <rect width='${total}' height='${total}' fill='#fff'/><path d='${pathD}'/></svg>`;

        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        a.download = `qr-${sizeCm}cm.svg`;
        
        a.click();
        URL.revokeObjectURL(a.href);
    };

    return (
        <div style={{ fontFamily: 'system-ui, sans-serif', padding: 16 }}>
            <style>{`
                @page { margin: 1cm; }
                @media print {
                body * { visibility: hidden !important; }
                    .print-area, .print-area * { visibility: visible !important; }
                    .print-area { position: absolute; left: 0; top: 0; }
                    .no-print { display: none !important; }
                }
            `}</style>

            <div className='no-print' style={{ display: 'grid', gap: 12 }}>
                <label>
                    QR size (cm, excluding quiet zone)
                    <input
                        type='number'
                        min={1}
                        max={50}
                        step={1}
                        value={sizeCm}
                        onChange={(e) => setSizeCm(Math.max(0.5, Number(e.target.value) || 0.5))}
                        style={{ width: '100%' }}
                    />
                </label>

                <label>
                    Error correction
                    <select value={ec} onChange={(e) => setEc(e.target.value as EC)} style={{ width: '100%' }}>
                        <option value='L'>L (7%), fewest modules, long range</option>
                        <option value='M'>M (15%)</option>
                        <option value='Q'>Q (25%)</option>
                        <option value='H'>H (30%), most damage tolerant, short range</option>
                    </select>
                </label>

                <label>
                    Quiet zone (modules)
                    <input
                        type='number'
                        min={0}
                        max={8}
                        value={quiet}
                        onChange={(e) => setQuiet(Math.max(0, Number(e.target.value) || 0))}
                        style={{ width: '100%' }}
                    />
                </label>

                <label>
                    Copies
                    <input
                        type='number'
                        min={1}
                        max={100}
                        value={copies}
                        onChange={(e) => setCopies(Math.max(1, Number(e.target.value) || 1))}
                        style={{ width: '100%' }}
                    />
                </label>

                <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={() => window.print()} disabled={!qr}>Print</button>
                    <button onClick={downloadSvg} disabled={!qr}>Download SVG</button>
                </div>

                <strong>
                    In the print dialog set scale to <b>100% / Actual size</b>, margins to Default or None, and
                    turn off "Headers and footers".
                </strong>
            </div>

            <div
                className='print-area'
                style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5cm', marginTop: 24 }}
            >
                {qr && Array.from({ length: copies }, (_, i) => <div key={i}>
                    { qr && (
                        <svg
                            viewBox={`0 0 ${total} ${total}`}
                            style={{ width: `${totalCm}cm`, height: `${totalCm}cm`, display: 'block' }}
                            shapeRendering='crispEdges'
                            xmlns='http://www.w3.org/2000/svg'
                        >
                            <rect width={total} height={total} fill='#fff' />
                            <path d={pathD} fill='#000' />
                        </svg>
                    )}
                </div>)}
            </div>
        </div>
    );
}