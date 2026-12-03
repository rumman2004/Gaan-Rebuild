/**
 * HorizontalShelf — shared FlatList horizontal shelf with consistent spacing,
 * getItemLayout fast scrolling, ErrorBoundary protection, and loading/error/empty states.
 */
import React, { type ReactElement } from "react";
import { FlatList, StyleSheet, View, type ListRenderItem } from "react-native";
import { SPACING } from "../../theme";
import { ErrorBoundary } from "../ErrorBoundary";
import { EmptyState, ErrorState } from "../primitives";
import { ShelfSkeleton } from "../ui/Skeleton";

export interface HorizontalShelfProps<T> {
  data: readonly T[];
  renderItem: ListRenderItem<T>;
  keyExtractor: (item: T, index: number) => string;
  itemWidth?: number;
  loading?: boolean;
  skeletonCircle?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyBody?: string;
  ListHeaderComponent?: ReactElement;
}

const ItemSeparator = () => <View style={styles.sep} />;

export function HorizontalShelf<T>({
  data,
  renderItem,
  keyExtractor,
  itemWidth = 152,
  loading = false,
  skeletonCircle = false,
  error = null,
  onRetry,
  emptyTitle,
  emptyBody,
  ListHeaderComponent,
}: HorizontalShelfProps<T>) {
  if (loading && data.length === 0) {
    return <ShelfSkeleton count={4} circle={skeletonCircle} />;
  }

  if (error && data.length === 0) {
    return <ErrorState title="Could not load section" body={error} onRetry={onRetry} />;
  }

  if (data.length === 0 && !ListHeaderComponent) {
    if (!emptyTitle) return null;
    return <EmptyState title={emptyTitle} body={emptyBody} style={styles.empty} />;
  }

  const slotWidth = itemWidth + 12;

  return (
    <ErrorBoundary>
      <FlatList
        horizontal
        data={data as T[]}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={ListHeaderComponent}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={ItemSeparator}
        initialNumToRender={5}
        maxToRenderPerBatch={6}
        windowSize={5}
        getItemLayout={
          ListHeaderComponent
            ? undefined
            : (_data, index) => ({
                length: slotWidth,
                offset: SPACING.lg + slotWidth * index,
                index,
              })
        }
      />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingHorizontal: SPACING.lg,
    alignItems: "flex-start",
  },
  sep: {
    width: 12,
  },
  empty: {
    paddingVertical: 16,
  },
});
