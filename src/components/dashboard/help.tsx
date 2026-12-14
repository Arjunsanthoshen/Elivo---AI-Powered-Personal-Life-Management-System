import { ThemedText } from '@/components/themed-text';

export function HelpContent() {
  return (
    <>
      <ThemedText type="smallBold">How do I restore a hidden module?</ThemedText>
      <ThemedText>Open Menu → Choose Your Modules, enable it and save your preferences.</ThemedText>
      <ThemedText type="smallBold">How do I add a reminder?</ThemedText>
      <ThemedText>
        Open Reminders, tap Add Reminder, then enter a title and date and save.
      </ThemedText>
      <ThemedText type="smallBold">Support</ThemedText>
      <ThemedText>
        Sample contact • support@example.com. Live support is unavailable in this demo.
      </ThemedText>
    </>
  );
}
