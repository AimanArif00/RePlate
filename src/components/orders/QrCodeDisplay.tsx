import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeDisplayProps {
  orderNumber: string;
  pickupCode: string;
}

export function QrCodeDisplay({ orderNumber, pickupCode }: QrCodeDisplayProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const payload = JSON.stringify({ orderNumber, pickupCode });

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(payload, {
      width: 180,
      margin: 1,
      color: { dark: '#292D25', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [payload]);

  return (
    <div className="flex flex-col items-center rounded-lg border border-[#E6E1D8] bg-white p-4 text-center">
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={`Pickup QR code for order ${orderNumber}`}
          className="h-36 w-36 rounded-lg border border-[#E6E1D8]"
        />
      ) : (
        <div className="flex h-36 w-36 items-center justify-center rounded-lg bg-[#F9F6EF] text-xs text-[#78766D]">
          QR Ready
        </div>
      )}
      <p className="mt-3 text-xs font-medium text-[#78766D]">Pickup Verification Code</p>
      <p className="mt-1.5 rounded-md bg-[#E8DCC8]/70 px-3 py-1 font-mono text-2xl font-bold tracking-[0.2em] text-[#292D25] tabular-nums">
        {pickupCode}
      </p>
    </div>
  );
}
