import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import * as Notifications from 'expo-notifications';
import { NavigationContainerRefWithCurrent } from '@react-navigation/native';
import { UserContext } from '../context/UserContext';
import { RootStackParamList } from '../types/navigation';
import { PushModalPayload } from '../components/PushNotificationModal';
import {
    abrirUrlExterna,
    configurarNotificaciones,
    PUSH_TIPO_PREPEDIDO_AUTORIZADO,
    PUSH_TIPO_SEGUIMIENTO_PEDIDO,
    PUSH_TIPO_SELLOS_ENTREGADOS,
    resolverLinkSeguimiento,
} from '../services/Push/pushNotificationService';

export interface UsePushListenersResult {
    modalNotification: PushModalPayload | null;
    dismissModalNotification: () => void;
}

/**
 * Configura las notificaciones, muestra modal con link cliqueable en primer plano
 * para SEGUIMIENTO_PEDIDO y atiende el toque sobre la notificación del sistema
 * (foreground, background y cold start) evitando procesar dos veces el mismo evento.
 */
export const usePushListeners = (
    navigationRef: NavigationContainerRefWithCurrent<RootStackParamList>
): UsePushListenersResult => {
    const user = useContext(UserContext)?.user;
    const lastNotificationResponse = Notifications.useLastNotificationResponse();
    const processedResponseIds = useRef<Set<string>>(new Set());
    const [modalNotification, setModalNotification] = useState<PushModalPayload | null>(null);

    const dismissModalNotification = useCallback(() => {
        setModalNotification(null);
    }, []);

    useEffect(() => {
        configurarNotificaciones();
    }, []);

    const manejarRespuesta = useCallback(
        (response: Notifications.NotificationResponse | null | undefined) => {
            if (!response) return;

            if (
                response.actionIdentifier &&
                response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER
            ) {
                return;
            }

            const notification = response.notification;
            const id = notification.request.identifier;
            if (id && processedResponseIds.current.has(id)) {
                return;
            }

            const content = notification.request.content;
            const data = (content.data ?? {}) as Record<string, unknown>;
            const tipo = typeof data.tipo === 'string' ? data.tipo : undefined;

            // 1. Seguimiento satelital: abre el enlace externo directamente (incluso en cold start sin login previo)
            if (tipo === PUSH_TIPO_SEGUIMIENTO_PEDIDO) {
                if (id) {
                    processedResponseIds.current.add(id);
                }
                Notifications.clearLastNotificationResponse?.();
                setModalNotification((prev) => (prev?.id === id ? null : prev));

                const link = resolverLinkSeguimiento(data, content.body);
                if (link) {
                    abrirUrlExterna(link);
                }
                return;
            }

            // 2. Navegaciones internas: requieren sesión activa y contenedor listo (no saltan el login)
            if (!user || !navigationRef.isReady()) return;

            if (tipo === PUSH_TIPO_PREPEDIDO_AUTORIZADO) {
                if (id) {
                    processedResponseIds.current.add(id);
                }
                Notifications.clearLastNotificationResponse?.();
                navigationRef.navigate('ListaPrePedido', {
                    codigocliente: user.codigocliente ?? undefined,
                });
            } else if (tipo === PUSH_TIPO_SELLOS_ENTREGADOS) {
                if (id) {
                    processedResponseIds.current.add(id);
                }
                Notifications.clearLastNotificationResponse?.();
                navigationRef.navigate('ValidaSellos');
            }
        },
        [user, navigationRef]
    );

    // Recepción con la app abierta en primer plano: mostrar modal con link cliqueable para SEGUIMIENTO_PEDIDO
    useEffect(() => {
        const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
            const id = notification.request.identifier;
            if (id && processedResponseIds.current.has(id)) return;

            const content = notification.request.content;
            const data = (content.data ?? {}) as Record<string, unknown>;
            if (data.tipo !== PUSH_TIPO_SEGUIMIENTO_PEDIDO) return;

            const link = resolverLinkSeguimiento(data, content.body);
            setModalNotification({
                id: id || String(Date.now()),
                title: content.title || 'Seguimiento de tu pedido',
                body: content.body || '',
                link,
            });
        });

        return () => receivedSub.remove();
    }, []);

    // Toque en notificación con la app abierta o en segundo plano + respaldo cold start asíncrono
    useEffect(() => {
        const responseSub = Notifications.addNotificationResponseReceivedListener(manejarRespuesta);

        Notifications.getLastNotificationResponseAsync()
            .then(manejarRespuesta)
            .catch((err) => console.log('FT::push-getLastNotificationResponseAsync', err));

        return () => responseSub.remove();
    }, [manejarRespuesta]);

    // Respaldo reactivo de cold start mediante useLastNotificationResponse
    useEffect(() => {
        if (lastNotificationResponse) {
            manejarRespuesta(lastNotificationResponse);
        }
    }, [lastNotificationResponse, manejarRespuesta]);

    return {
        modalNotification,
        dismissModalNotification,
    };
};
