import { Pressable, StyleSheet } from 'react-native';

import React from 'react';

export interface PressableSurfaceProps {
    accessibilityLabel: string;
    children: React.ReactNode;
    onPress: () => void;
}

/** Makes a composed surface (such as a card) tappable with button semantics and pressed feedback. */
const PressableSurface: React.FC<PressableSurfaceProps> = ({
    accessibilityLabel,
    children,
    onPress
}) => (
    <Pressable
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => (pressed ? styles.pressed : undefined)}>
        {children}
    </Pressable>
);

export default PressableSurface;

const styles = StyleSheet.create({
    pressed: {
        opacity: 0.7
    }
});
