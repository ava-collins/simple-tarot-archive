import React, { useEffect, useState } from 'react';

import Button from '../atoms/button';
import FeedbackText from '../atoms/feedback-text';
import InputField from '../molecules/input-field';
import {
    KeyboardTypeOptions,
    Pressable,
    StyleSheet,
    Text,
    View
} from 'react-native';
import type { FormError } from '@simpletarot/hooks/server';
import theme from '../utils/theme';


export interface LoginFormProps {
    email: string;
    password: string;
    error?: string | null;
    isLoading?: boolean;
    onSignUpPress?: () => void;
    onEmailChange: (text: string) => void;
    onPasswordChange: (text: string) => void;
    onSubmit: () => void;
    errors: FormError[];
}

const LoginForm: React.FC<LoginFormProps> = ({
    email,
    password,
    error,
    isLoading = false,
    errors,
    onSignUpPress,
    onEmailChange,
    onPasswordChange,
    onSubmit
}) => {
    const [emailError, setEmailError] = useState<FormError | false>(false);
    const [passwordError, setPasswordError] = useState<FormError | false>(false);

    useEffect(() => {
        if (errors && errors.length === 0) {
            setEmailError(false);
            setPasswordError(false);

            return;
        }
        if (errors && errors.length > 0) {
            const emailErr = errors.find(err => err && err.type === 'emailAddress');
            const passwordErr = errors.find(err => err && err.type === 'password');

            setEmailError(emailErr ? emailErr : false);
            setPasswordError(passwordErr ? passwordErr : false);
        }
    }, [errors]);

    const emailProps = {
        label: 'Email*',
        placeholder: 'Enter your email',
        value: email,
        textContentType: 'emailAddress' as const,
        hasError: !!emailError,
        keyboardType: 'email-address' as KeyboardTypeOptions,
        onChangeText: onEmailChange
    };

    const passwordProps = {
        label: 'Password*',
        placeholder: 'Enter your password',
        value: password,
        textContentType: 'password' as const,
        hasError: !!passwordError,
        keyboardType: 'default' as KeyboardTypeOptions,
        onChangeText: onPasswordChange
    };

    return (
        <>
            <InputField
                feedback={emailError ? emailError.message : undefined}
                inputProps={emailProps}
            />
            <InputField
                feedback={passwordError ? passwordError.message : undefined}
                inputProps={passwordProps}
            />
            <FeedbackText>{error}</FeedbackText>
            <View style={styles.action}>
                <Button
                    label={isLoading ? 'Logging in...' : 'Login'}
                    onPress={onSubmit}
                    disabled={isLoading || errors.length > 0}
                />
            </View>
            {onSignUpPress ? (
                <Pressable
                    accessibilityRole="link"
                    onPress={onSignUpPress}
                    style={({ pressed }) => [
                        styles.link,
                        pressed && styles.pressedLink
                    ]}>
                    <Text style={styles.linkText}>Create an account</Text>
                </Pressable>
            ) : null}
        </>
    );
};

export default LoginForm;

const styles = StyleSheet.create({
    action: {
        marginBottom: 20
    },
    link: {
        alignSelf: 'center',
        paddingVertical: 8
    },
    linkText: {
        color: theme.colors.primary,
        fontSize: 14,
        fontWeight: '600'
    },
    pressedLink: {
        opacity: 0.7
    }
});
