import { useRscAvatarImage } from '@simpletarot/hooks/client';
import { AvatarDisplay } from '@simpletarot/ui';

import { listAvatarThumbnails } from './avatar-api';

type RscAvatarImageProps = {
    accessToken: string | null | undefined;
    saved?: string;
    size?: number | 'small' | 'medium' | 'large' | 'xlarge';
};

export function RscAvatarImage({
    accessToken,
    saved,
    size = 'xlarge'
}: RscAvatarImageProps) {
    const { avatarImage, getNewAvatarImage, saveAvatarImage } = useRscAvatarImage({
        accessToken,
        listAvatarThumbnails: listAvatarThumbnails,
        saved
    });

    return (
        <AvatarDisplay
            size={size}
            imageUri={avatarImage}
            onPress={getNewAvatarImage}
            onLongPress={saveAvatarImage}
        />
    );
}
