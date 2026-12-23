import { ActivityIndicator, View } from 'react-native';
import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { useCardStyle } from '@/hooks/use-card-style';
import { useTheme } from '@/hooks/use-theme';
import { isProcessing, processingLabel, processingMessage, type ProcessingState } from './processing';

export function ProcessingCard({ state, onRetry, onReprocess, reprocessDisabled }: {
  state?: ProcessingState & { running?: boolean };
  onRetry: () => void;
  onReprocess?: () => void;
  reprocessDisabled?: boolean;
}) {
  const theme = useTheme();
  const card = useCardStyle();
  const stage = state?.stage;
  const busy = !!state?.running || (!state?.error && isProcessing(stage));
  const textReady = stage === 'text_ready' || stage === 'analyzing' || stage === 'analysis_failed'
    || stage === 'analysis_blocked' || stage === 'completed';
  const complete = stage === 'completed';
  const message = state && processingMessage(state);
  const retryLabel = state?.error || stage === 'extraction_failed' || stage === 'analysis_failed'
    ? 'Retry Processing' : stage === 'analysis_blocked' && state?.reason !== 'input_limit' ? 'Retry Processing' : stage === 'text_ready'
      ? 'Continue Analysis' : stage === 'uploaded' ? 'Start Processing' : undefined;
  return <View style={[card, { padding: 14, gap: 8 }]} accessibilityLiveRegion="polite">
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {(!state || busy) && <ActivityIndicator color={theme.accent} accessibilityLabel="Processing status loading" />}
      <ThemedText type="smallBold" style={{ flex: 1 }}>{stage ? processingLabel(stage) : 'Checking processing status…'}</ThemedText>
    </View>
    {stage !== 'health_workflow' && stage !== 'health_processing' && <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 2, now: complete ? 2 : textReady ? 1 : 0 }}>
      <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: textReady ? theme.accent : theme.divider }} />
      <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: complete ? theme.accent : theme.divider }} />
    </View>}
    {message && <ThemedText type="small" themeColor={state?.error || stage?.endsWith('_failed') ? 'error' : 'textSecondary'}>{message}</ThemedText>}
    {!!retryLabel && !busy && <Button label={retryLabel} variant="outline" disabled={reprocessDisabled} onPress={onRetry} />}
    {complete && !busy && !retryLabel && onReprocess && <Button label="Reprocess Document" variant="outline" disabled={reprocessDisabled} onPress={onReprocess} />}
  </View>;
}
