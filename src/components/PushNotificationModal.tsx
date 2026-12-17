import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons as Icon } from '@expo/vector-icons';
import { abrirUrlExterna, esUrlHttpValida } from '../services/Push/pushNotificationService';

export interface PushModalPayload {
    id: string;
    title: string;
    body: string;
    link: string | null;
}

interface PushNotificationModalProps {
    notification: PushModalPayload | null;
    onClose: () => void;
}

const URL_SPLIT_REGEX = /(https?:\/\/\S+)/gi;

export const PushNotificationModal: React.FC<PushNotificationModalProps> = ({
    notification,
    onClose,
}) => {
    if (!notification) return null;

    const handlePressLink = async (url: string) => {
        onClose();
        await abrirUrlExterna(url);
    };

    const bodyText = notification.body || '';
    const segments = bodyText ? bodyText.split(URL_SPLIT_REGEX) : [];
    const linkAlreadyInBody =
        !!notification.link &&
        bodyText.toLowerCase().includes(notification.link.toLowerCase());

    return (
        <Modal
            visible={!!notification}
            transparent
            animationType="fade"
            onRequestClose={onClose}
        >
            <View style={styles.overlay}>
                <View style={styles.card}>
                    <View style={styles.iconCircle}>
                        <Icon name="navigate-outline" size={32} color="#1565C0" />
                    </View>

                    <Text style={styles.title}>
                        {notification.title || 'Seguimiento de tu pedido'}
                    </Text>

                    {segments.length > 0 && (
                        <Text style={styles.bodyText}>
                            {segments.map((part, index) => {
                                if (esUrlHttpValida(part)) {
                                    return (
                                        <Text
                                            key={`url-${index}`}
                                            style={styles.linkText}
                                            onPress={() => handlePressLink(part)}
                                        >
                                            {part}
                                        </Text>
                                    );
                                }
                                return <Text key={`txt-${index}`}>{part}</Text>;
                            })}
                        </Text>
                    )}

                    {notification.link && !linkAlreadyInBody && (
                        <Text
                            style={[styles.linkText, styles.standaloneLink]}
                            onPress={() => handlePressLink(notification.link!)}
                        >
                            {notification.link}
                        </Text>
                    )}

                    <View style={styles.buttonRow}>
                        {notification.link && (
                            <TouchableOpacity
                                style={styles.primaryButton}
                                activeOpacity={0.8}
                                onPress={() => handlePressLink(notification.link!)}
                            >
                                <Icon name="open-outline" size={18} color="#FFFFFF" />
                                <Text style={styles.primaryButtonText}>Abrir seguimiento</Text>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity
                            style={styles.secondaryButton}
                            activeOpacity={0.8}
                            onPress={onClose}
                        >
                            <Text style={styles.secondaryButtonText}>Cerrar</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.55)',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 24,
    },
    card: {
        width: '100%',
        maxWidth: 380,
        backgroundColor: '#FFFFFF',
        borderRadius: 22,
        padding: 24,
        alignItems: 'center',
        elevation: 10,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.25,
        shadowRadius: 12,
    },
    iconCircle: {
        width: 64,
        height: 64,
        borderRadius: 32,
        backgroundColor: '#EFF6FF',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 14,
    },
    title: {
        fontSize: 19,
        fontWeight: '700',
        color: '#111827',
        textAlign: 'center',
        marginBottom: 10,
    },
    bodyText: {
        fontSize: 15,
        color: '#4B5563',
        textAlign: 'center',
        lineHeight: 22,
        marginBottom: 18,
    },
    linkText: {
        color: '#1565C0',
        textDecorationLine: 'underline',
        fontWeight: '600',
    },
    standaloneLink: {
        fontSize: 15,
        textAlign: 'center',
        marginBottom: 18,
    },
    buttonRow: {
        width: '100%',
        gap: 10,
    },
    primaryButton: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: '#1565C0',
        paddingVertical: 12,
        paddingHorizontal: 20,
        borderRadius: 12,
    },
    primaryButtonText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
    },
    secondaryButton: {
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#F3F4F6',
        paddingVertical: 11,
        paddingHorizontal: 20,
        borderRadius: 12,
    },
    fullWidthButton: {
        backgroundColor: '#1565C0',
    },
    secondaryButtonText: {
        color: '#374151',
        fontSize: 15,
        fontWeight: '600',
    },
});

export default PushNotificationModal;
