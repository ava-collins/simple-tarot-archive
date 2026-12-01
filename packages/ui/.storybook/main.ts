import { dirname, join } from 'path';

import type { StorybookConfig } from '@storybook/react-native-web-vite';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);

/**
 * This function is used to resolve the absolute path of a package.
 * It is needed in projects that use Yarn PnP or are set up within a monorepo.
 */
function getAbsolutePath(value: string): any {
    return dirname(require.resolve(join(value, 'package.json')));
}
/**
 * esbuild's dependency pre-bundling rejects imports of names a module does
 * not export; Metro and Rollup tolerate them. Stub the two files that trip it
 * and do nothing on web:
 * - expo-modules-core `ts-declarations/global.js` imports type-only names as
 *   values (SDK 58, expo-modules-core 58.2.0).
 * - react-native-svg `fabric/NativeSvgSoundModule.js` imports
 *   `TurboModuleRegistry`, which react-native-web lacks; it is only
 *   required on Android (react-native-svg 15.16.0).
 */
const WEB_DEAD_MODULES =
    /(expo-modules-core\/build\/ts-declarations\/global|react-native-svg\/lib\/module\/fabric\/NativeSvgSoundModule)\.js$/;

const stubWebDeadModules = {
    name: 'stub-web-dead-modules',
    setup(build: {
        onLoad: (
            options: { filter: RegExp },
            callback: () => { contents: string; loader: 'js' }
        ) => void;
    }) {
        build.onLoad({ filter: WEB_DEAD_MODULES }, () => ({
            contents: 'export default undefined;',
            loader: 'js'
        }));
    }
};

const config: StorybookConfig = {
    stories: ['../stories/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
    addons: ['@storybook/addon-docs'],
    framework: {
        name: getAbsolutePath('@storybook/react-native-web-vite'),
        options: {
            modulesToTranspile: [
                'react-native-reanimated',
                'react-native-worklets',
                '@simpletarot/hooks'
            ],
            pluginReactOptions: {
                babel: {
                    plugins: [
                        '@babel/plugin-proposal-export-namespace-from',
                        [
                            'react-native-reanimated/plugin',
                            {
                                disableSourceMaps: true
                            }
                        ]
                    ]
                }
            }
        }
    },
    viteFinal: async config => {
        const { mergeConfig } = await import('vite');

        return mergeConfig(config, {
            optimizeDeps: {
                exclude: ['react-native-reanimated', 'react-native-worklets'],
                esbuildOptions: {
                    plugins: [stubWebDeadModules]
                }
            },
            resolve: {
                alias: {
                    'react-native$': 'react-native-web',
                    // react-native-svg's web build imports this registry, which
                    // react-native 0.88 no longer installs. Mirror Expo's Metro
                    // web redirect (withMetroMultiPlatform, SDK 58).
                    '@react-native/assets-registry/registry':
                        'react-native-web/asset-registry',
                    'react-native-reanimated':
                        join(
                            dirname(fileURLToPath(import.meta.url)),
                            'reanimated.tsx'
                        )
                }
            }
        });
    },
    staticDirs: ['../public']
};

export default config;
