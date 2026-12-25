import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { ThemedText } from '@/components/themed-text';
import { Controls, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useNotifications } from './store';
import { formatNotificationTime, resolveNotificationTarget, type AppNotification } from './types';

function iconFor(type: AppNotification['type']) {
  if (type === 'document_ready_for_review') {
    return { ios: 'doc.text.magnifyingglass' as const, android: 'fact_check' as const, colorKey: 'warning' as const };
  }
  if (type === 'document_analyzed') {
    return { ios: 'checkmark.circle.fill' as const, android: 'check_circle' as const, colorKey: 'success' as const };
  }
  if (type === 'document_processing_failed') {
    return { ios: 'exclamationmark.triangle.fill' as const, android: 'error' as const, colorKey: 'error' as const };
  }
  return { ios: 'doc.text' as const, android: 'description' as const, colorKey: 'info' as const };
}

export function NotificationCenterModal({
  visible,
  onClose,
  onRetryDocument,
}: {
  visible: boolean;
  onClose: () => void;
  onRetryDocument?: (documentId: string) => void;
}) {
  const { items, unreadCount, error, markAsRead, markAllAsRead, dismiss, clearAll } = useNotifications();
  const theme = useTheme();

  function handleAction(item: AppNotification) {
    void markAsRead(item.id);
    onClose();
    if (item.type === 'document_processing_failed' && item.documentId && onRetryDocument) {
      onRetryDocument(item.documentId);
      router.push({ pathname: '/documents/review', params: { id: item.documentId } });
      return;
    }
    const target = resolveNotificationTarget(item);
    if (target) router.push(target);
  }

  return (
    <Modal transparent animationType="fade" visible={visible} onRequestClose={onClose}>
      <SafeAreaView style={[styles.scrim, { backgroundColor: theme.scrim }]}>
        <View style={styles.backdrop}>
          <Pressable accessibilityLabel="Dismiss notifications" style={StyleSheet.absoluteFill} onPress={onClose} />
          <View style={[styles.sheet, { backgroundColor: theme.card, borderColor: theme.divider }]}>
            <View style={[styles.header, { borderBottomColor: theme.divider }]}>
              <View style={styles.titleRow}>
                <ThemedText accessibilityRole="header" style={Typography.heading}>
                  Notifications
                </ThemedText>
                {unreadCount > 0 && (
                  <View style={[styles.countPill, { backgroundColor: theme.tile }]}>
                    <ThemedText style={[Typography.compact, { color: theme.accent, fontWeight: '700' }]}>
                      {unreadCount} unread
                    </ThemedText>
                  </View>
                )}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn}>
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={20}
                  tintColor={theme.icon}
                />
              </Pressable>
            </View>

            {items.length > 0 && (
              <View style={[styles.toolbar, { borderBottomColor: theme.divider }]}>
                <Pressable
                  accessibilityRole="button"
                  disabled={unreadCount === 0}
                  onPress={() => void markAllAsRead()}
                  style={[styles.toolbarBtn, unreadCount === 0 && { opacity: 0.45 }]}>
                  <ThemedText type="smallBold" themeColor="accent">
                    Mark all read
                  </ThemedText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void clearAll()}
                  style={styles.toolbarBtn}>
                  <ThemedText type="smallBold" themeColor="textSecondary">
                    Clear all
                  </ThemedText>
                </Pressable>
              </View>
            )}

            {!!error && (
              <View style={[styles.errorBar, { borderBottomColor: theme.divider }]}>
                <ThemedText themeColor="error" style={Typography.caption}>
                  {error}
                </ThemedText>
              </View>
            )}
            <ScrollView contentContainerStyle={styles.list}>
              {items.length === 0 ? (
                <EmptyState
                  ios="bell"
                  icon="notifications_none"
                  title="You're all caught up"
                  description="Important updates like document processing progress and review alerts will appear here."
                />
              ) : (
                items.map((item) => {
                  const tone = iconFor(item.type);
                  const tint = theme[tone.colorKey];
                  const isUnread = !item.readAt;
                  const timeLabel = formatNotificationTime(item.createdAt);
                  const target = resolveNotificationTarget(item);
                  return (
                    <View
                      key={item.id}
                      style={[
                        styles.item,
                        {
                          backgroundColor: isUnread ? theme.summary : theme.card,
                          borderColor: theme.divider,
                        },
                      ]}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          if (target) handleAction(item);
                          else void markAsRead(item.id);
                        }}
                        style={styles.itemBody}>
                        <View style={styles.iconCol}>
                          {item.type === 'document_processing_started' ? (
                            <ActivityIndicator size="small" color={tint} />
                          ) : (
                            <SymbolView
                              name={{ ios: tone.ios, android: tone.android, web: tone.android }}
                              size={22}
                              tintColor={tint}
                            />
                          )}
                        </View>
                        <View style={styles.textCol}>
                          <View style={styles.itemTitleRow}>
                            {isUnread && (
                              <View
                                accessibilityLabel="Unread"
                                style={[styles.unreadDot, { backgroundColor: theme.error }]}
                              />
                            )}
                            <ThemedText type="smallBold" style={{ flex: 1 }}>
                              {item.title}
                            </ThemedText>
                            {!!timeLabel && (
                              <ThemedText themeColor="textSecondary" style={Typography.compact}>
                                {timeLabel}
                              </ThemedText>
                            )}
                          </View>
                          <ThemedText themeColor="textSecondary" style={Typography.caption}>
                            {item.message}
                          </ThemedText>
                          {!!item.actionLabel && !!target && (
                            <View style={styles.actionRow}>
                              <Pressable
                                accessibilityRole="button"
                                onPress={() => handleAction(item)}
                                style={[styles.actionChip, { backgroundColor: theme.tile }]}>
                                <ThemedText style={[Typography.compact, { color: theme.accent, fontWeight: '700' }]}>
                                  {item.actionLabel}
                                </ThemedText>
                              </Pressable>
                            </View>
                          )}
                        </View>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Dismiss ${item.title}`}
                        hitSlop={6}
                        onPress={() => void dismiss(item.id)}
                        style={styles.dismissBtn}>
                        <SymbolView
                          name={{ ios: 'xmark', android: 'close', web: 'close' }}
                          size={16}
                          tintColor={theme.textSecondary}
                        />
                      </Pressable>
                    </View>
                  );
                })
              )}
            </ScrollView>

            <View style={[styles.footer, { borderTopColor: theme.divider }]}>
              <Button label="Close" variant="outline" onPress={onClose} />
            </View>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1 },
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18 },
  sheet: {
    width: '100%',
    maxWidth: Controls.maxWidth,
    maxHeight: '85%',
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  countPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  closeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  toolbarBtn: { paddingVertical: 6, paddingHorizontal: 4 },
  errorBar: { paddingHorizontal: 18, paddingVertical: 8, borderBottomWidth: 1 },
  list: { padding: 14, gap: 10 },
  item: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  itemBody: {
    flex: 1,
    flexDirection: 'row',
    gap: 10,
    padding: 12,
  },
  iconCol: { width: 26, alignItems: 'center', paddingTop: 2 },
  textCol: { flex: 1, gap: 4 },
  itemTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  actionRow: { flexDirection: 'row', marginTop: 4 },
  actionChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  dismissBtn: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingHorizontal: 18, paddingVertical: 12, borderTopWidth: 1 },
});
