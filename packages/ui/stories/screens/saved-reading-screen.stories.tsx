import { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { expect, fn } from 'storybook/test';

import mdx from './saved-reading-screen.mdx';
import SavedReadingScreen from './saved-reading-screen';

const reading = {
    cardIndex: 0,
    cardName: 'Fool',
    position: 'guidance',
    reversed: false,
    summary: 'A clear beginning asks for curiosity before certainty.',
    text: 'Begin with a lighter grip and let the first step teach you.'
};

const baseArgs = {
    isAuthLoading: false,
    isSignedIn: true,
    onHistoryPress: () => console.log('History pressed'),
    onSignInPress: () => console.log('Sign in pressed')
};

const meta = {
    title: 'Screens/SavedReadingScreen',
    component: SavedReadingScreen,
    parameters: {
        layout: 'padded',
        viewport: { value: 'iphone14pro', isRotated: false },
        docs: {
            page: mdx,
            description: {
                component:
                    'Reopens a saved reading: full-screen states compose ScreenState; a ready reading renders SingleCardResultScreen unchanged.'
            }
        }
    },
    tags: ['autodocs']
} satisfies Meta<typeof SavedReadingScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {
    args: {
        ...baseArgs,
        onHistoryPress: fn(),
        reading,
        status: 'ready'
    },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole('button', { name: 'Done' }));
        await expect(args.onHistoryPress).toHaveBeenCalledTimes(1);
    }
};

export const ReadyReversed: Story = {
    args: {
        ...baseArgs,
        reading: {
            ...reading,
            cardIndex: 22,
            cardName: 'Ace of Wands',
            reversed: true,
            text: 'A spark stalls until the doubt behind it is named.'
        },
        status: 'ready'
    }
};

export const Loading: Story = {
    args: {
        ...baseArgs,
        status: 'loading'
    }
};

export const Error: Story = {
    args: {
        ...baseArgs,
        onHistoryPress: fn(),
        status: 'error'
    },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(
            canvas.getByRole('button', { name: 'Back to history' })
        );
        await expect(args.onHistoryPress).toHaveBeenCalledTimes(1);
    }
};

export const Unsupported: Story = {
    args: {
        ...baseArgs,
        status: 'unsupported'
    }
};

export const AuthLoading: Story = {
    args: {
        ...baseArgs,
        isAuthLoading: true,
        status: 'loading'
    }
};

export const SignedOut: Story = {
    args: {
        ...baseArgs,
        isSignedIn: false,
        status: 'loading'
    }
};
