import { Image } from 'expo-image';
import { Pressable, View } from 'react-native';

import { Icon, styles } from '@/components/module-screen';
import { ThemedText } from '@/components/themed-text';
import { Typography } from '@/constants/theme';
import { useCardStyle } from '@/hooks/use-card-style';
import type { VaultFile } from './data';

export { ModuleScreen as DocumentScreen, Icon, icons, styles } from '@/components/module-screen';

export function FileRow({
  file,
  onPress,
  onRemove,
}: {
  file: VaultFile;
  onPress?: () => void;
  onRemove?: () => void;
}) {
  const card = useCardStyle();
  const logo =
    file.category === 'Education'
      ? require('@/assets/images/documents/red.png')
      : file.category === 'Insurance'
        ? require('@/assets/images/documents/teal.png')
        : require('@/assets/images/documents/blue.png');
  const content = (
    <>
      <Image source={logo} style={{ width: 30, height: 35 }} />
      <View style={{ flex: 1 }}>
        <ThemedText style={Typography.link}>{file.name}</ThemedText>
        <ThemedText themeColor="textSecondary" style={Typography.caption}>
          {onRemove ? file.size + '  •  PDF' : file.category + '  •  ' + file.size}
        </ThemedText>
      </View>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove file"
          hitSlop={10}
          onPress={onRemove}>
          <Icon name="plus" rotation={45} />
        </Pressable>
      ) : (
        <Icon name="next" size={18} />
      )}
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={[card, styles.row]}>
      {content}
    </Pressable>
  ) : (
    <View style={[card, styles.row]}>{content}</View>
  );
}
