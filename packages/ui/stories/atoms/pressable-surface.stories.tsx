import { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { Text } from 'react-native';
import { expect, fn } from 'storybook/test';

import mdx from './pressable-surface.mdx';
import PressableSurface from './pressable-surface';

const meta = {
    title: 'Atoms/PressableSurface',
    component: PressableSurface,
    parameters: {
        docs: {
            page: mdx
        }
    },
    tags: ['autodocs']
} satisfies Meta<typeof PressableSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    args: {
        accessibilityLabel: 'Open item',
        children: <Text>Tap this surface</Text>,
        onPress: fn()
    },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole('button', { name: 'Open item' }));
        await expect(args.onPress).toHaveBeenCalledTimes(1);
    }
};
