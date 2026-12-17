import * as eva from '@eva-design/eva';
import { ApplicationProvider, IconRegistry } from '@ui-kitten/components';
import { EvaIconsPack } from '@ui-kitten/eva-icons';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import React from 'react';
import { LogBox } from 'react-native';
import LoginScreen from './src/app/Login/LoginScreen';

// Ignorar advertencias específicas de UI Kitten que son ruidosas pero no fatales
LogBox.ignoreLogs([
  'Cannot update during an existing state transition',
  'InteractionManager has been deprecated',
]);
import NotaPedidoScreen from './src/app/NotaPedido/NotaPedidoScreen';
import PrePedidoScreen from './src/app/PrePedido/PrePedidoScreen';
import { ThemeProvider } from './src/components/theme';
import { UserProvider } from './src/context/UserContext';
import { RootStackParamList } from './src/types/navigation'; // Importa los tipos
import RecuperarClaveScreen from './src/app/Login/RecuperarClaveScreen';
import { ListaNotaPedidoScreen } from './src/app/NotaPedido/ListaNotaPedidoScreen';
import { ListaPrePedidoScreen } from './src/app/PrePedido/ListaPrePedidoScreen';
import MenuOperativoScreen from './src/app/MenuOperativo/MenuOperativoScreen';
import ValidaSellosScreen from './src/app/validaSellos/ValidaSellosScreen';
import VolumenTotalScreen from './src/app/VolumenTotal/VolumenTotalScreen';
import BorrarUsuarioScreen from './src/app/Login/BorrarUsuarioScreen';
import { usePushListeners } from './src/hooks/usePushListeners';
import { PushNotificationModal } from './src/components/PushNotificationModal';





const Stack = createStackNavigator<RootStackParamList>(); // ✅ Tipado del Stack
const navigationRef = createNavigationContainerRef<RootStackParamList>();

// Activa los listeners de push dentro de UserProvider y muestra el modal in-app con enlaces cliqueables
const PushListeners = () => {
  const { modalNotification, dismissModalNotification } = usePushListeners(navigationRef);
  return (
    <PushNotificationModal
      notification={modalNotification}
      onClose={dismissModalNotification}
    />
  );
};

export default function App() {
  return (
    <>
      <IconRegistry icons={EvaIconsPack} />
      <SafeAreaProvider>
        <ApplicationProvider {...eva} theme={eva.light}>
          <UserProvider>
            <ThemeProvider>
              <NavigationContainer ref={navigationRef}>
                <PushListeners />
                <Stack.Navigator
                  initialRouteName="Login"
                  screenOptions={{ headerShown: false }}
                >
                  <Stack.Screen name="Login" component={LoginScreen} />
                  <Stack.Screen name="RecuperarClave" component={RecuperarClaveScreen} />
                  <Stack.Screen name="BorrarUsuario" component={BorrarUsuarioScreen} />
                  <Stack.Screen name="NotaPedido" component={NotaPedidoScreen} />
                  <Stack.Screen name="PrePedido" component={PrePedidoScreen} />
                  <Stack.Screen name="ListaNotaPedido" component={ListaNotaPedidoScreen} />
                  <Stack.Screen name="ListaPrePedido" component={ListaPrePedidoScreen} />
                  <Stack.Screen name="MenuOperativo" component={MenuOperativoScreen} />
                  <Stack.Screen name="ValidaSellos" component={ValidaSellosScreen} />
                  <Stack.Screen name="VolumenTotal" component={VolumenTotalScreen} />

                </Stack.Navigator>
              </NavigationContainer>
            </ThemeProvider>
          </UserProvider>
        </ApplicationProvider>
      </SafeAreaProvider>
    </>
  );
}

