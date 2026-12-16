import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef } from 'react';
import { Modal, Text, View } from 'react-native';
import { t } from '../lib/i18n';
import { Button } from './ui';

/** Full-screen QR scanner; calls onScan once per opening. */
export function Scanner({
  visible,
  onClose,
  onScan,
}: {
  visible: boolean;
  onClose: () => void;
  onScan: (data: string) => void;
}) {
  const [perm, requestPerm] = useCameraPermissions();
  const done = useRef(false);
  if (!visible) {
    done.current = false;
    return null;
  }
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 bg-black">
        {perm?.granted ? (
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => {
              if (done.current) return;
              done.current = true;
              onScan(data);
            }}
          />
        ) : (
          <View className="flex-1 items-center justify-center gap-4 p-6">
            <Text className="text-center text-white">{t.mobile.scanner.permission}</Text>
            <Button title={t.mobile.scanner.allow} onPress={() => void requestPerm()} />
          </View>
        )}
        <View className="gap-2 p-4">
          <Text className="text-center text-white">{t.mobile.scanner.hint}</Text>
          <Button title={t.mobile.common.cancel} variant="secondary" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
