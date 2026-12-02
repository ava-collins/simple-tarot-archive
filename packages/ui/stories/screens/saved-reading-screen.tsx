import ScreenState from '../molecules/screen-state';
import MobileView from '../templates/mobile-view';
import SingleCardResultScreen from './single-card-result-screen';

export type SavedReadingStatus = 'loading' | 'ready' | 'error' | 'unsupported';

export type SavedReadingScreenProps = {
    isAuthLoading: boolean;
    isSignedIn: boolean;
    onHistoryPress: () => void;
    onSignInPress: () => void;
    reading?: {
        cardIndex: number;
        cardName: string;
        position: string;
        reversed: boolean;
        summary: string;
        text: string;
    };
    status: SavedReadingStatus;
};

const TITLE = 'Saved reading';

export default function SavedReadingScreen({
    isAuthLoading,
    isSignedIn,
    onHistoryPress,
    onSignInPress,
    reading,
    status
}: SavedReadingScreenProps) {
    if (isAuthLoading) {
        return (
            <MobileView>
                <ScreenState kind="status" message="Checking session..." />
            </MobileView>
        );
    }

    if (!isSignedIn) {
        return (
            <MobileView>
                <ScreenState
                    action={{ label: 'Sign in', onPress: onSignInPress }}
                    kind="prompt"
                    message="Sign in to see this reading."
                    title={TITLE}
                />
            </MobileView>
        );
    }

    if (status === 'ready' && reading) {
        return (
            <SingleCardResultScreen
                {...reading}
                onDonePress={onHistoryPress}
                onHistoryPress={onHistoryPress}
            />
        );
    }

    if (status === 'loading') {
        return (
            <MobileView>
                <ScreenState kind="status" message="Opening reading..." />
            </MobileView>
        );
    }

    return (
        <MobileView>
            <ScreenState
                action={{ label: 'Back to history', onPress: onHistoryPress }}
                kind="prompt"
                message={
                    status === 'unsupported'
                        ? "This reading type can't be displayed yet."
                        : "This reading couldn't be opened."
                }
                title={TITLE}
            />
        </MobileView>
    );
}
