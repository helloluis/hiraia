import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

/** Measure the remaining native viewport after header and safe-area footer layout.
 * The card may grow beyond this minimum; its text and artwork are never squeezed.
 */
export function ReadingViewport({ header, footer, children }: {
  header: ReactNode;
  footer: ReactNode;
  children: (minimumHeight: number) => ReactNode;
}) {
  const [height, setHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  return <View testID="reading-viewport" style={{ flex: 1 }}>
    <View testID="reading-header">{header}</View>
    <ScrollView testID="reading-scroll" style={{ flex: 1 }}
      // Own an overflowing reading gesture through its end. Android nested
      // scrolling otherwise hands the unused distance to the outer page list,
      // which can leave two pages half visible without a pager drag-end event.
      // Fitting cards leave swipes to the existing pager; next/history navigation
      // remains available outside the overflowing text pane.
      nestedScrollEnabled={false} disallowInterruption
      scrollEnabled={contentHeight > height + 1}
      onContentSizeChange={(_width, nextHeight) => setContentHeight(nextHeight)}
      keyboardShouldPersistTaps="handled"
      onLayout={event => setHeight(event.nativeEvent.layout.height)}>
      {children(height)}
    </ScrollView>
    <View testID="reading-footer">{footer}</View>
  </View>;
}
