import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CategoryDetailScreen } from '@/features/discovery/ui/CategoryDetailScreen';

export default function CategoryDetailRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const categoryId = Array.isArray(id) ? (id[0] ?? '') : (id ?? '');
  return <CategoryDetailScreen categoryId={categoryId} />;
}
