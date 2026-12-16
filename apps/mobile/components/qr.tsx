import QRCode from 'qrcode';
import { useMemo } from 'react';
import { View } from 'react-native';

/** A QR code drawn with Views (no SVG dependency). Quiet zone of 2 modules. */
export function Qr({ value, size = 200 }: { value: string; size?: number }) {
  const { n, cells } = useMemo(() => {
    const q = QRCode.create(value, { errorCorrectionLevel: 'M' });
    return { n: q.modules.size, cells: q.modules.data };
  }, [value]);
  const quiet = 2;
  const cell = Math.floor(size / (n + quiet * 2));
  const rows = [];
  for (let y = 0; y < n; y++) {
    const row = [];
    for (let x = 0; x < n; x++)
      row.push(
        <View
          key={x}
          style={{ width: cell, height: cell, backgroundColor: cells[y * n + x] ? '#000' : '#fff' }}
        />,
      );
    rows.push(
      <View key={y} style={{ flexDirection: 'row' }}>
        {row}
      </View>,
    );
  }
  return (
    <View
      accessibilityLabel="Pickup QR code"
      style={{ padding: cell * quiet, backgroundColor: '#fff', alignSelf: 'center' }}
    >
      {rows}
    </View>
  );
}
