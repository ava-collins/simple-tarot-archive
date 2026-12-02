import {
    toSingleCardView,
    useReadingDetail,
    type UseReadingDetailResult
} from '@simpletarot/hooks/client';
import { SavedReadingScreen, type SavedReadingScreenProps } from '@simpletarot/ui';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';

import { useAuth } from '@/auth/use-auth';
import { getReadingOnServer } from '@/readings/server-actions';

const toScreenState = ({
    reading,
    status
}: UseReadingDetailResult): Pick<SavedReadingScreenProps, 'reading' | 'status'> => {
    if (status === 'error') {
        return { status: 'error' };
    }

    if (status !== 'ready' || !reading) {
        return { status: 'loading' };
    }

    const card = toSingleCardView(reading.reading);

    return card ? { reading: card, status: 'ready' } : { status: 'unsupported' };
};

export default function SavedReadingRoute() {
    const { entryId } = useLocalSearchParams<{ entryId?: string }>();
    const { isLoading: isAuthLoading, isSignedIn, tokens } = useAuth();
    const router = useRouter();
    const detail = useReadingDetail({
        accessToken: tokens?.accessToken,
        entryId,
        getReading: getReadingOnServer
    });

    return (
        <SavedReadingScreen
            {...toScreenState(detail)}
            isAuthLoading={isAuthLoading}
            isSignedIn={isSignedIn}
            onHistoryPress={() => router.replace('/readings' as Href)}
            onSignInPress={() => router.push('/auth/sign-in' as Href)}
        />
    );
}
