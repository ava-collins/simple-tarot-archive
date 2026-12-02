import { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { expect, fn } from 'storybook/test';

import mdx from './reading-list-card.mdx';
import ReadingListCard from './reading-list-card';

const meta = {
    title: 'Molecules/ReadingListCard',
    component: ReadingListCard,
    parameters: {
        docs: {
            page: mdx,
            description: {
                component:
                    'Neutral presentation uses the shared black, white, and grey theme tokens; status feedback uses its semantic theme color.'
            }
        }
    },
    tags: ['autodocs']
} satisfies Meta<typeof ReadingListCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    args: {
        createdAtLabel: 'Jul 2, 2026, 10:00 AM',
        question: 'What should I notice today?',
        spread: 'single_card',
        summary: 'A clear beginning asks for curiosity before certainty.'
    }
};

export const WithoutQuestion: Story = {
    args: {
        createdAtLabel: 'Jul 3, 2026, 8:15 PM',
        question: 'Single card reading',
        spread: 'single_card',
        summary: 'The card points toward a steady next step.'
    }
};

export const Pressable: Story = {
    args: {
        createdAtLabel: 'Jul 2, 2026, 10:00 AM',
        onPress: fn(),
        question: 'What should I notice today?',
        spread: 'single_card',
        summary: 'A clear beginning asks for curiosity before certainty.'
    },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(
            canvas.getByRole('button', {
                name: 'Open reading: What should I notice today?'
            })
        );
        await expect(args.onPress).toHaveBeenCalledTimes(1);
    }
};
