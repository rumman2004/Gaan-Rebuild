/**
 * Playlist Quick-Filter Chips, Search & Sort Controls — ported from SOURCE src/components/PlaylistFilterBar.tsx.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  ArrowUpDown,
  Check,
  ChevronDown,
  Clock,
  Flame,
  HardDrive,
  Heart,
  ListFilter,
  RotateCcw,
  Search,
  User,
  X,
} from "lucide-react-native";
import type { FilterChip, SortOption } from "../hooks/usePlaylistFilter";
import { useUI, type MenuItem } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";

export const SORT_LABELS: Record<SortOption, string> = {
  custom: "Custom order",
  recent: "Recently added",
  oldest: "Oldest added",
  most_played: "Most played",
  title_asc: "Title (A–Z)",
  title_desc: "Title (Z–A)",
  artist_asc: "Artist (A–Z)",
  duration_desc: "Duration (Longest)",
  duration_asc: "Duration (Shortest)",
};

export interface PlaylistFilterBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeChip: FilterChip;
  onChipChange: (c: FilterChip) => void;
  sortOption: SortOption;
  onSortChange: (s: SortOption) => void;
  allowCustom?: boolean;
  hasLiked: boolean;
  hasDownloads: boolean;
  hasLocal: boolean;
  totalCount: number;
  filteredCount: number;
}

export function PlaylistFilterBar({
  searchQuery,
  onSearchChange,
  activeChip,
  onChipChange,
  sortOption,
  onSortChange,
  allowCustom = true,
  hasLiked,
  hasDownloads,
  hasLocal,
  totalCount,
  filteredCount,
}: PlaylistFilterBarProps) {
  const theme = useTheme();
  const openContextMenu = useUI((s) => s.openContextMenu);
  const defaultSort: SortOption = allowCustom ? "custom" : "recent";

  const openSortMenu = () => {
    const items: MenuItem[] = [
      { label: "Sort songs by", header: true },
      ...(allowCustom
        ? [{ label: "Custom order", icon: ListFilter, checked: sortOption === "custom", action: () => onSortChange("custom") }]
        : []),
      { label: "Recently added", icon: Clock, checked: sortOption === "recent", action: () => onSortChange("recent") },
      { label: "Oldest added", icon: Clock, checked: sortOption === "oldest", action: () => onSortChange("oldest") },
      { label: "Most played", icon: Flame, checked: sortOption === "most_played", action: () => onSortChange("most_played") },
      { label: "Title (A–Z)", icon: ArrowDownAZ, checked: sortOption === "title_asc", action: () => onSortChange("title_asc") },
      { label: "Title (Z–A)", icon: ArrowUpAZ, checked: sortOption === "title_desc", action: () => onSortChange("title_desc") },
      { label: "Artist (A–Z)", icon: User, checked: sortOption === "artist_asc", action: () => onSortChange("artist_asc") },
      { label: "Duration (Longest first)", icon: Clock, checked: sortOption === "duration_desc", action: () => onSortChange("duration_desc") },
      { label: "Duration (Shortest first)", icon: Clock, checked: sortOption === "duration_asc", action: () => onSortChange("duration_asc") },
    ];
    openContextMenu(0, 0, items);
  };

  const isFilteredOrSorted = searchQuery.trim().length > 0 || activeChip !== "all" || sortOption !== defaultSort;

  const chip = (key: FilterChip, label: string, Icon?: typeof Heart) => {
    const active = activeChip === key;
    return (
      <Pressable
        key={key}
        onPress={() => onChipChange(active && key !== "all" ? "all" : key)}
        style={[
          styles.chip,
          { backgroundColor: active ? theme.primary : theme.elevated },
        ]}
      >
        {Icon && <Icon size={13} color={active ? theme.onPrimary : theme.inkDim} />}
        <Text style={{ fontSize: 13, fontWeight: active ? "700" : "500", color: active ? theme.onPrimary : theme.inkHi }}>
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.host}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsScroll}>
        {chip("all", "All")}
        {hasLiked && chip("liked", "Liked", Heart)}
        {hasDownloads && chip("downloaded", "Downloaded", Check)}
        {hasLocal && chip("local", "On device", HardDrive)}
      </ScrollView>

      <View style={styles.controlsRow}>
        <View style={[styles.searchBox, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}>
          <Search size={15} color={theme.inkFaint} />
          <TextInput
            value={searchQuery}
            onChangeText={onSearchChange}
            placeholder="Find in playlist…"
            placeholderTextColor={theme.inkFaint}
            style={[styles.input, { color: theme.inkHi }]}
            returnKeyType="search"
          />
          {!!searchQuery && (
            <Pressable onPress={() => onSearchChange("")} hitSlop={10} accessibilityLabel="Clear filter search">
              <X size={15} color={theme.inkDim} />
            </Pressable>
          )}
        </View>

        <Pressable
          onPress={openSortMenu}
          style={[styles.sortBtn, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}
          accessibilityRole="button"
          accessibilityLabel="Sort songs"
        >
          <ArrowUpDown size={14} color={theme.inkDim} />
          <Text style={{ fontSize: 13, fontWeight: "600", color: theme.inkHi }} numberOfLines={1}>
            {SORT_LABELS[sortOption]}
          </Text>
          <ChevronDown size={14} color={theme.inkDim} />
        </Pressable>
      </View>

      {isFilteredOrSorted && (
        <View style={styles.statusRow}>
          <Text style={{ fontSize: 12, color: theme.inkDim }}>
            Showing {filteredCount} of {totalCount} {totalCount === 1 ? "song" : "songs"}
          </Text>
          <Pressable
            onPress={() => {
              onSearchChange("");
              onChipChange("all");
              onSortChange(defaultSort);
            }}
            style={styles.resetBtn}
            hitSlop={8}
          >
            <RotateCcw size={12} color={theme.accent} />
            <Text style={{ fontSize: 12, fontWeight: "600", color: theme.accent }}>Reset filters</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 10,
    gap: 10,
  },
  chipsScroll: {
    flexDirection: "row",
    gap: 8,
  },
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchBox: {
    flex: 1,
    minHeight: TOUCH_TARGET_MIN,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 8,
  },
  sortBtn: {
    minHeight: TOUCH_TARGET_MIN,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    maxWidth: 180,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  resetBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 32,
  },
});
