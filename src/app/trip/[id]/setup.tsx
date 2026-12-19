import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { TripSetup } from '../../../components/TripSetup';
import { Screen } from '../../../components/ui';

export default function TripSetupScreen() {
  const { id, step } = useLocalSearchParams<{ id: string; step?: string }>();
  return (
    <Screen>
      <TripSetup key={id} tripId={id} initialStep={step ? Number(step) : 0} />
    </Screen>
  );
}
