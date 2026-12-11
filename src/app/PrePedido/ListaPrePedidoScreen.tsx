import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { StackNavigationProp } from '@react-navigation/stack';
import React, { useEffect, useState, useMemo } from 'react';
import {
    Alert,
    StyleSheet,
    TouchableOpacity,
    View,
    Image,
    ScrollView,
    Text,
    TextInput,
} from 'react-native';
import { Ionicons as Icon } from '@expo/vector-icons';
import { format, parseISO, isToday, isYesterday, addDays, isSameDay } from 'date-fns';
import ScreenWrapper from '../../components/ScreenWrapper';
import { useUser } from '../../hooks';
import { getListasPrePedido, terminalService, obtenerTerminalCliente, detallePrePedidoService } from '../../services';
import {
    ApiResponse,
    ListaNotaPedidoInterace,
    RootStackParamList,
    TerminalClienteInterface,
} from '../../types';
import BrandLogo from '../../components/BrandLogo';


type NavigationProps = StackNavigationProp<RootStackParamList, 'Login'>;
type RouteProps = RouteProp<RootStackParamList, 'ListaPrePedido'>;

const cleanProductName = (name: string) => {
    if (!name) return 'Desconocido';
    let clean = String(name);
    // Remover "DES" inicial opcional con o sin guion
    clean = clean.replace(/^DES\s*-?\s*/i, '');
    // Remover códigos numéricos iniciales (ej. 0101-)
    clean = clean.replace(/^\d+\s*-\s*/, '');
    // Remover códigos de letras iniciales (ej. -DDR-, DDR-, -DGT-)
    clean = clean.replace(/^-?[a-zA-Z]+\s*-\s*/, '');
    // Remover espacios o guiones sobrantes al inicio
    clean = clean.replace(/^[\s\-]+/, '');
    // Reemplazar puntos por espacios
    clean = clean.replace(/\./g, ' ');
    return clean.trim();
};

/** Parsea fechas: ISO, yyyy/MM/dd, dd/MM/yyyy, dd/MM (sin año), timestamp.
 *  IMPORTANTE: Siempre crea la fecha en hora LOCAL para que
 *  isSameDay / isToday / isYesterday funcionen correctamente. */
const parseDate = (fecha: string | number | undefined | null): Date | null => {
    if (fecha == null) return null;
    if (typeof fecha === 'number') {
        const d = new Date(fecha);
        return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof fecha !== 'string' || !fecha.trim()) return null;
    const raw = String(fecha).trim();
    try {
        const norm = raw.replace(/\//g, '-');
        // YYYY-MM-DD o YYYY-MM-DDTHH...
        const ymd = norm.match(/(\d{4})-(\d{2})-(\d{2})/);
        if (ymd) {
            // Crear fecha LOCAL (no UTC) para evitar desfase de zona horaria
            const date = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
            return Number.isNaN(date.getTime()) ? null : date;
        }
        // DD-MM-YYYY o DD/MM/YYYY
        const dmy = norm.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
        if (dmy) {
            const [, d, m, y] = dmy;
            const date = new Date(Number(y), Number(m) - 1, Number(d));
            return Number.isNaN(date.getTime()) ? null : date;
        }
        // DD/MM o DD-MM (sin año): asumimos el año actual
        const dm = norm.match(/^(\d{1,2})-(\d{1,2})$/);
        if (dm) {
            const [, d, m] = dm;
            const year = new Date().getFullYear();
            const date = new Date(year, Number(m) - 1, Number(d));
            return Number.isNaN(date.getTime()) ? null : date;
        }
        const date = new Date(raw);
        return Number.isNaN(date.getTime()) ? null : date;
    } catch {
        return null;
    }
};

/** Convierte un valor a string de fecha YYYY-MM-DD. */
const aFechaString = (v: string | number | undefined | null): string => {
    if (v == null) return '';
    if (typeof v === 'number') {
        const d = new Date(v);
        return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    return s || '';
};

/** Extrae de un objeto cualquier valor que parezca una fecha (key contiene "fecha"). */
const extraerFechasDeObjeto = (obj: unknown): string[] => {
    const valores: string[] = [];
    if (obj == null || typeof obj !== 'object') return valores;
    const record = obj as Record<string, unknown>;
    for (const key of Object.keys(record)) {
        if (!key.toLowerCase().includes('fecha')) continue;
        const v = record[key];
        if (v == null) continue;
        if (typeof v === 'number') {
            const d = new Date(v);
            if (!Number.isNaN(d.getTime())) valores.push(d.toISOString().slice(0, 10));
        } else if (typeof v === 'string' && v.trim()) {
            valores.push(String(v).trim());
        } else if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
            valores.push(...extraerFechasDeObjeto(v));
        }
    }
    return valores;
};

/** Normaliza un ítem del API: asegura fechaVenta, fechaDespacho, cliente y terminal. */
const normalizarItemLista = (item: unknown): ListaNotaPedidoInterace & {
    fechaVenta: string;
    fechaDespacho: string;
    nombreCliente?: string;
    codigoCliente?: string;
    nombreTerminal?: string;
    codigoTerminal?: string;
    usuarioactual?: string;
    nombreProducto?: string;
    volumenAutorizado?: string | number;
    medida?: string;
    numeroPedido?: string;
} => {
    const raw = (item || {}) as any;



    // 1. Buscar campos de venta/generación
    console.log("FT:: LINEA RECUPERADA:", raw.numeroPrePedido + " - " + raw.fechaventa);
    let venta = String(raw.fechaventa ?? raw.fechaVenta ?? raw.fechaGeneracion ?? raw.fechageneracion ?? raw.fecha ?? '').trim();

    // 2. Buscar campos de despacho/entrega
    console.log("FT:: LINEA RECUPERADA:", raw.numeroPrePedido + " - " + raw.fechaDespacho);
    let despacho = String(raw.fechadespacho ?? raw.fechaDespacho ?? raw.fechaentrega ?? raw.fechaEntrega ?? raw.entrega ?? '').trim();

    // 3. Fallback: buscar cualquier cosa que parezca fecha si los campos principales fallan
    if (!venta || !despacho) {
        const fechas = extraerFechasDeObjeto(item);
        if (!venta) venta = fechas[0] || '';
        if (!despacho) despacho = fechas[1] || fechas[0] || '';
    }

    // Si aún así no hay nada, asumimos 'hoy' para no dejarlo vacío
    if (!venta) venta = 'hoy';
    if (!despacho) despacho = venta;

    // Helper para buscar nombre en un objeto o valor
    const extractName = (val: any): string => {
        if (!val) return '';
        if (typeof val === 'string' && val.trim().length > 0) {
            if (/^\d{8,}$/.test(val)) return '';
            return val;
        }
        if (typeof val === 'object') {
            return String(val.nombrecomercial ?? val.nombreComercial ?? val.nombre ?? val.razonsocial ?? val.razonSocial ?? '');
        }
        return '';
    };

    return {
        ...raw,
        // ATENCIÓN: El API usa nombres invertidos.
        // API fechaDespacho = fecha de CREACIÓN del pedido → UI campo GENERADA (norm.fechaVenta)
        // API fechaVenta    = fecha de DESPACHO/ENTREGA   → UI campo DESPACHO (norm.fechaDespacho)
        fechaVenta: despacho,    // norm.fechaVenta ← API fechaDespacho (creación)
        fechaDespacho: venta,    // norm.fechaDespacho ← API fechaVenta (despacho)
        nombreCliente: extractName(raw.nombreCliente ?? raw.nombrecliente ?? raw.cliente),
        codigoCliente: String(raw.codigoCliente ?? raw.codigocliente ?? (raw.cliente?.codigo ?? '')),
        nombreTerminal: extractName(raw.nombreTerminal ?? raw.nombreterminal ?? raw.terminal ?? raw.estacion),
        codigoTerminal: String(raw.codigoTerminal ?? raw.codigoterminal ?? (raw.terminal?.codigo ?? '')),
        usuarioactual: String(raw.usuarioactual ?? raw.usuarioActual ?? ''),
        codigoproducto: String(raw.codigoproducto ?? raw.codigoProducto ?? ''),
        codigoComercializadora: String(raw.codigoComercializadora ?? raw.codigocomercializadora ?? ''),
        nombreProducto: cleanProductName(String(raw.NombreProducto ?? raw.nombreproducto ?? raw.nombreProducto ?? '')),
        volumenAutorizado: raw.volumenautorizado ?? raw.volumenAutorizado ?? raw.volumennaturalautorizado ?? '',
        volumenRequerido: raw.numeroGuia ?? raw.volumennaturalrequerido ?? raw.volumensolicitado ?? raw.volumenrequerido ?? raw.volumenautorizado ?? '',
        medida: String(raw.medida ?? ''),
        // Soportar numeroNotaPedido (respuesta prepedido) y otros campos
        numeroPedido: String(raw.numeroPrePedido ?? raw.numeroprepedido ?? raw.numeroNotaPedido ?? raw.numeronotapedido ?? raw.numeroNotaPedido ?? raw.numero ?? raw.prepedidoPK?.numero ?? raw.notapedidoPK?.numero ?? ''),
        // Campo de autorización: el API devuelve "numeroFactura (Autorizado)" con espacios
        numeroFactura: String(raw['numeroFactura (Autorizado)'] ?? raw.numeroFactura ?? raw.numerofactura ?? ''),
    };
};

/** Convierte fecha a etiqueta legible.
 *  Maneja strings literales ("hoy","ayer","mañana") Y fechas reales. */
const resolverEtiquetaFecha = (fecha: string | number | undefined, etiquetasPermitidas: string[]): string => {
    if (!fecha) return 'Hoy';
    const val = String(fecha).trim().toLowerCase();

    // 1. Si el API devolvió un string literal o lo forzamos arriba, lo usamos directamente
    if (val.includes('hoy') && etiquetasPermitidas.includes('Hoy')) return 'Hoy';
    if (val.includes('ayer') && etiquetasPermitidas.includes('Ayer')) return 'Ayer';
    if ((val.includes('mañana') || val.includes('manana')) && etiquetasPermitidas.includes('Mañana')) return 'Mañana';

    // 2. Si es una fecha real o ISO, intentamos parsearla
    const date = parseDate(fecha);
    if (!date) {
        // Fallback: si no es parseable pero es un string corto, mostrarlo tal cual
        if (val.length > 0 && val.length < 15) return val.charAt(0).toUpperCase() + val.slice(1);
        return 'Hoy';
    }

    const today = new Date();
    if (isSameDay(date, today)) return 'Hoy';
    if (isSameDay(date, addDays(today, -1))) return 'Ayer';
    if (isSameDay(date, addDays(today, 1))) return etiquetasPermitidas.includes('Mañana') ? 'Mañana' : format(date, 'dd/MM');

    // Para fechas más antiguas: mostrar la fecha como dd/MM
    return format(date, 'dd/MM');
};

/** Convierte literales del API ("hoy", "mañana", "ayer") a un objeto Date real.
 *  El API devuelve estos strings en vez de fechas concretas cuando el pedido
 *  es muy reciente. Retorna null si el valor ya es una fecha real (dd/MM, etc.). */
const resolverLiteralAFecha = (valor: string): Date | null => {
    const v = valor.trim().toLowerCase();
    const hoy = new Date();
    if (v === 'hoy') return hoy;
    if (v === 'ayer') return addDays(hoy, -1);
    if (v === 'mañana' || v === 'manana') return addDays(hoy, 1);
    return null; // No es un literal — parsear como fecha normal
};

/** Para GENERADA:
 *  - usarEtiquetas=true (filtro "Hoy"): muestra "Hoy" o "Ayer"
 *  - usarEtiquetas=false (ayer / últimos X días): siempre dd/MM */
const formatGeneradaDate = (fecha: string | undefined, usarEtiquetas: boolean): string => {
    if (!fecha) return usarEtiquetas ? 'Hoy' : format(new Date(), 'dd/MM');

    // Resolver literales del API primero
    const literal = resolverLiteralAFecha(fecha);
    if (literal) {
        if (usarEtiquetas) return resolverEtiquetaFecha(fecha, ['Hoy', 'Ayer']);
        return format(literal, 'dd/MM');
    }

    if (usarEtiquetas) return resolverEtiquetaFecha(fecha, ['Hoy', 'Ayer']);
    const date = parseDate(fecha);
    return date ? format(date, 'dd/MM') : format(new Date(), 'dd/MM');
};

/** Para DESPACHO:
 *  - usarEtiquetas=true (filtro "Hoy"): muestra "Hoy" o "Mañana"
 *  - usarEtiquetas=false (ayer / últimos X días): siempre dd/MM */
const formatDespacharDate = (fecha: string | number | undefined, usarEtiquetas: boolean): string => {
    if (!fecha) return usarEtiquetas ? 'Hoy' : format(new Date(), 'dd/MM');

    // Resolver literales del API primero
    const str = String(fecha).trim();
    const literal = resolverLiteralAFecha(str);
    if (literal) {
        if (usarEtiquetas) return resolverEtiquetaFecha(fecha, ['Hoy', 'Mañana']);
        return format(literal, 'dd/MM');
    }

    if (usarEtiquetas) return resolverEtiquetaFecha(fecha, ['Hoy', 'Mañana']);
    const date = parseDate(str);
    return date ? format(date, 'dd/MM') : format(new Date(), 'dd/MM');
};

const renderStatusPill = (value: string | undefined, isFilled: boolean) => {
    const text = value && String(value).trim() ? value : 'AUN NO';
    const isFilledState = isFilled && text !== 'AUN NO';
    return (
        <View style={[styles.pill, isFilledState ? styles.pillGreen : styles.pillGray]}>
            <View style={[styles.pillDot, isFilledState ? styles.pillDotGreen : styles.pillDotGray]} />
            <Text style={[styles.pillText, isFilledState ? styles.pillTextGreen : styles.pillTextGray]} numberOfLines={1}>
                {text}
            </Text>
        </View>
    );
};

export const ListaPrePedidoScreen = () => {
    const { user, logout } = useUser();
    const navigation = useNavigation<NavigationProps>();
    const route = useRoute<RouteProps>();
    const { codigocliente: paramCodigoCliente, nombreCliente: paramNombreCliente } = route.params || {};

    // Determina si es usuario regular (8 dígitos) o admin/agente comercializadora (adco / agco)
    const nivelOperacion = (user?.niveloperacion || '').trim().toLowerCase();
    const esAdcoOAgco = nivelOperacion === 'adco' || nivelOperacion === 'agco';
    const isAdmin = esAdcoOAgco || (user?.codigo ? !/^\d{8}$/.test(user.codigo) : false);
    const isNumericUser = !esAdcoOAgco && (user?.codigo ? /^\d+$/.test(user.codigo) : false);

    const ayer = new Date();
    // ayer.setDate(ayer.getDate() - 1); // Remove yesterday logic
    const fechaActual = format(ayer, 'yyyy/MM/dd');

    const [listaNPs, setListaNPs] = useState<(ListaNotaPedidoInterace & {
        fechaVenta: string; fechaDespacho: string;
        nombreCliente?: string; codigoCliente?: string;
        nombreTerminal?: string; codigoTerminal?: string;
        nombreProducto?: string; volumenAutorizado?: string | number; medida?: string;
        numeroPedido?: string;
    })[]>([]);
    const [loading, setLoading] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);
    const [volumenesInput, setVolumenesInput] = useState<Record<string, string>>({});
    const [resolvedClientName, setResolvedClientName] = useState<string>('');
    const [searchText, setSearchText] = useState<string>('');
    const [showSearch, setShowSearch] = useState<boolean>(false);
    const itemsPerPage = 10;

    // Filtro de fechas
    const opcionesFechas = ['Hoy', 'Ayer', 'Últimos 3 días', 'Últimos 5 días', 'Últimos 7 días'];
    const [filtroFecha, setFiltroFecha] = useState<string>('Hoy');
    const [showFechaDropdown, setShowFechaDropdown] = useState(false);

    // Novedad: Buscador de clientes
    const [allClientes, setAllClientes] = useState<TerminalClienteInterface[]>([]);
    const [clienteSearchText, setClienteSearchText] = useState('');
    const [showClienteDropdown, setShowClienteDropdown] = useState(false);
    const [selectedCliente, setSelectedCliente] = useState<TerminalClienteInterface | null>(null);
    const [loadingClientes, setLoadingClientes] = useState(false);

    useEffect(() => {
        if (isAdmin && !paramCodigoCliente && user?.codigocomercializadora) {
            const fetchClientes = async () => {
                try {
                    setLoadingClientes(true);
                    const response = await obtenerTerminalCliente.getResource<ApiResponse<TerminalClienteInterface>>(
                        'porsupervisorzonalcomercializadora',
                        '',
                        {
                            codigocomercializadora: user.codigocomercializadora,
                            supervisorzonal: user.codigo
                        }
                    );
                    if (response.retorno && Array.isArray(response.retorno) && response.retorno.length > 0) {
                        setAllClientes(response.retorno);
                    }
                } catch (e) {
                    console.error('Error fetching clients:', e);
                } finally {
                    setLoadingClientes(false);
                }
            };
            fetchClientes();
        }
    }, [isAdmin, paramCodigoCliente, user]);

    const filteredClientes = useMemo(() => {
        const q = (clienteSearchText ?? '').trim().toLowerCase();
        if (!q) return allClientes;
        return allClientes.filter((c) => {
            const cod = (c.codigo ?? (c as any).clientePK?.codigo ?? '').toLowerCase();
            const nom = (c.nombrecomercial ?? c.nombre ?? '').toLowerCase();
            return cod.includes(q) || nom.includes(q);
        });
    }, [allClientes, clienteSearchText]);

    const fetchClientName = async (codigo: string): Promise<string> => {
        if (!codigo) return '';
        try {
            const response = await obtenerTerminalCliente.getResource<ApiResponse<any>>(
                'porComercializadoraCliente',
                '',
                {
                    codigocomercializadora: user?.codigocomercializadora,
                    codigo: codigo
                }
            );
            if (response.retorno && response.retorno[0]) {
                return String(response.retorno[0].nombrecomercial || response.retorno[0].nombre || '');
            }
        } catch (e) {
            console.error('Error resolviendo nombre cliente:', e);
        }
        return '';
    };

    const handleAutorizarPedido = async (np: any) => {
        if (user?.codigo && /^\d+$/.test(user.codigo)) {
            Alert.alert("Acceso denegado", "Los usuarios numéricos no tienen permitido autorizar pre-pedidos.");
            return;
        }

        const volInput = volumenesInput[`${np.numeroPedido}-${np.codigoproducto}`];
        if (!volInput || Number(volInput) <= 0) {
            Alert.alert("Atención", "Ingresa un volumen válido mayor a cero antes de autorizar.");
            return;
        }

        try {
            setLoading(true);
            const payload = {
                detalleprepedidoPK: {
                    codigoabastecedora: "0001",
                    codigocomercializadora: np.codigoComercializadora || user?.codigocomercializadora,
                    numero: np.numeroPedido,
                    codigoproducto: np.codigoproducto,
                    codigomedida: "01"
                },
                volumennaturalrequerido: Number(np.volumenRequerido || 0),
                volumennaturalautorizado: Number(volInput),
                usuarioactual: user?.nombrever || user?.codigo || "ADMIN",
                activo: true,
                autorizado: "SI",
                numeronp: "0",
                selloinicial: 0,
                sellofinal: 0,
                compartimento1: 0,
                compartimento2: 0,
                compartimento3: 0,
                compartimento4: 0,
                compartimento5: 0,
                compartimento6: 0,
                compartimento7: 0,
                compartimento8: 0,
                compartimento9: 0,
                compartimento10: 0,
                medida: {
                    codigo: "01"
                },
                producto: {
                    codigo: np.codigoproducto,
                    codigoareamercadeo: {
                        codigo: "01"
                    }
                }
            };

            console.log("PAYLOAD AUTORIZACION:", JSON.stringify(payload, null, 2));

            await detallePrePedidoService.autorizar(payload);
            Alert.alert("Éxito", "El pre-pedido ha sido autorizado correctamente.");
            setVolumenesInput(prev => ({ ...prev, [`${np.numeroPedido}-${np.codigoproducto}`]: '' }));
            getListaNP(); // Refrescar la lista
        } catch (error: any) {
            console.error("Error al autorizar pre-pedido", error);
            if (error.response) {
                console.error("Respuesta del servidor:", error.response.data);
                Alert.alert("Error del servidor", JSON.stringify(error.response.data).substring(0, 200));
            } else {
                Alert.alert("Error", "No se pudo autorizar el pre-pedido. Intenta de nuevo.");
            }
        } finally {
            setLoading(false);
        }
    };

    const getListaNP = async (overrideFiltroFecha?: string) => {
        const codClienteToUse = paramCodigoCliente || selectedCliente?.codigo || (selectedCliente as any)?.clientePK?.codigo || (!isAdmin ? (user?.codigocliente || user?.codigo) : null);

        if (!codClienteToUse) {
            setListaNPs([]);
            return;
        }

        // BUG FIX: Calcular el nombre del cliente LOCALMENTE en esta ejecución,
        // sin depender del estado `resolvedClientName` que puede ser stale.
        // 1) Fuente más directa: el objeto selectedCliente ya tiene el nombre (viene del dropdown)
        // 2) Si viene de params (navegación desde otra pantalla), usar paramNombreCliente
        // 3) Si no hay ninguno, hacer await al API para tenerlo ANTES de normalizar los ítems
        let localClientName =
            paramNombreCliente ||
            selectedCliente?.nombrecomercial ||
            selectedCliente?.nombre ||
            '';

        if (!localClientName) {
            localClientName = await fetchClientName(codClienteToUse);
        }

        // Persistir en el estado para el indicador de búsqueda activa
        if (localClientName) {
            setResolvedClientName(localClientName);
        }

        try {
            setLoading(true);

            // Usar el filtro pasado explícitamente o el del estado actual
            const filtroActual = overrideFiltroFecha ?? filtroFecha;

            // Calcular la fecha según filtro (el API acepta una sola fecha: pfechaventa)
            const today = new Date();
            let fechaConsulta = format(today, 'yyyy/MM/dd');

            switch (filtroActual) {
                case 'Hoy':
                    fechaConsulta = format(today, 'yyyy/MM/dd');
                    break;
                case 'Ayer':
                    const ayer = new Date(today);
                    ayer.setDate(today.getDate() - 1);
                    fechaConsulta = format(ayer, 'yyyy/MM/dd');
                    break;
                case 'Últimos 3 días':
                    const hace3 = new Date(today);
                    hace3.setDate(today.getDate() - 3);
                    fechaConsulta = format(hace3, 'yyyy/MM/dd');
                    break;
                case 'Últimos 5 días':
                    const hace5 = new Date(today);
                    hace5.setDate(today.getDate() - 5);
                    fechaConsulta = format(hace5, 'yyyy/MM/dd');
                    break;
                case 'Últimos 7 días':
                    const hace7 = new Date(today);
                    hace7.setDate(today.getDate() - 7);
                    fechaConsulta = format(hace7, 'yyyy/MM/dd');
                    break;
                default:
                    fechaConsulta = format(today, 'yyyy/MM/dd');
            }

            const params: Record<string, any> = {
                pcodigocomercializadora: user?.codigocomercializadora,
                pcodigocliente: codClienteToUse,
                pfechaventa: fechaConsulta,
            };

            console.log('🔍 Buscando prepedidos con params:', JSON.stringify(params));

            const response = await getListasPrePedido.getResource<
                ApiResponse<ListaNotaPedidoInterace>
            >(
                'ec.com.infinity.modelo.prepedido/buscarprepedidosfacturadosdespachados',
                '',
                params
            );

            if (response.retorno && response.retorno.length > 0) {
                // BUG FIX: Usar `localClientName` (ya resuelto con await) en vez del estado
                // `resolvedClientName` que podría tener el nombre del cliente anterior.
                let normalized = response.retorno.map((item: unknown) => {
                    const norm = normalizarItemLista(item);
                    if (!norm.nombreCliente && (norm.codigoCliente === codClienteToUse || !norm.codigoCliente)) {
                        norm.nombreCliente = localClientName;
                    }
                    // NOTA: NO sobreescribir fechaVenta con fechaConsulta.
                    // Si el API no devuelve fechaVenta y cae a 'hoy', eso es correcto:
                    // significa que el pedido fue creado hoy. formatGeneradaDate lo
                    // formatea como la fecha real de hoy (dd/MM).
                    return norm;
                });

                setListaNPs(normalized);
                setCurrentPage(1); // Resetear paginación al buscar

                // Resolver nombres de OTROS clientes distintos al seleccionado (si los hubiera)
                const clientesFaltantes = [...new Set(normalized
                    .filter(item => !item.nombreCliente && item.codigoCliente && item.codigoCliente !== codClienteToUse)
                    .map(item => item.codigoCliente))] as string[];

                clientesFaltantes.forEach(async (codigo) => {
                    try {
                        const nombre = await fetchClientName(codigo);
                        if (nombre) {
                            setListaNPs(prev => prev.map(item =>
                                item.codigoCliente === codigo
                                    ? { ...item, nombreCliente: nombre }
                                    : item
                            ));
                        }
                    } catch (e) {
                        console.error(`Error resolviendo cliente ${codigo}:`, e);
                    }
                });
            } else {
                setListaNPs([]);
                Alert.alert('Aviso', 'No se encontraron pre-pedidos.');
            }
        } catch (error: any) {
            console.error('Error de red:', error);
            Alert.alert('Error', `No se pudo conectar al servidor: ${error.message}`);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const codClienteToUse = paramCodigoCliente || selectedCliente?.codigo || (selectedCliente as any)?.clientePK?.codigo || (!isAdmin ? (user?.codigocliente || user?.codigo) : null);
        if (user?.codigocomercializadora && codClienteToUse) {
            getListaNP(filtroFecha);
        } else if (isAdmin && !codClienteToUse) {
            setListaNPs([]);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, isAdmin, paramCodigoCliente, selectedCliente, filtroFecha]);


    const filteredNPs = searchText.trim()
        ? listaNPs.filter(np => {
            const q = searchText.trim().toLowerCase();
            return (
                (np.numeroPedido || '').toLowerCase().includes(q) ||
                (np.nombreProducto || '').toLowerCase().includes(q) ||
                (np.nombreCliente || '').toLowerCase().includes(q) ||
                (np.codigoCliente || '').toLowerCase().includes(q)
            );
        })
        : listaNPs;

    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    const currentItems = filteredNPs.slice(startIndex, endIndex);
    const totalPages = Math.max(1, Math.ceil(filteredNPs.length / itemsPerPage));

    const handleNextPage = () => {
        if (currentPage < totalPages) setCurrentPage((prev) => prev + 1);
    };

    const handlePrevPage = () => {
        if (currentPage > 1) setCurrentPage((prev) => prev - 1);
    };

    const onLogout = async () => {
        await logout();
        navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
    };

    return (
        <ScreenWrapper>
            <View style={styles.screen}>
                <View style={styles.header}>
                    <TouchableOpacity
                        style={styles.headerButtonLeft}
                        onPress={() => navigation.goBack()}
                    >
                        <Icon name="chevron-back" size={32} color="#9CA3AF" />
                    </TouchableOpacity>

                    <View style={styles.headerCenter}>
                        <BrandLogo codigoComercializadora={user?.codigocomercializadora || ''} />
                        <Text style={styles.headerTitle} numberOfLines={1}>
                            {isAdmin && paramNombreCliente ? `PREPEDIDOS: ${paramNombreCliente}` : 'TUS PREPEDIDOS'}
                        </Text>
                    </View>

                    <TouchableOpacity
                        style={styles.headerButtonRight}
                        onPress={onLogout}
                    >
                        <Icon name="log-out-outline" size={26} color="#DC2626" />
                    </TouchableOpacity>
                </View>


                {/* Selector de Cliente (Solo para administradores) */}
                {isAdmin && !paramCodigoCliente && (
                    <View style={styles.clienteSelectorContainer}>
                        <Text style={styles.sectionTitle}>SELECCIONE UN CLIENTE</Text>
                        <TouchableOpacity
                            style={styles.clienteSelectorButton}
                            onPress={() => {
                                setShowSearch(false);
                                setShowFechaDropdown(false);
                                setShowClienteDropdown(!showClienteDropdown);
                            }}
                        >
                            <View style={styles.clienteSelectorContent}>
                                <View style={[styles.iconCircle, { backgroundColor: '#E0E7FF' }]}>
                                    <Icon name="person" size={20} color="#3B82F6" />
                                </View>
                                <View style={styles.clienteSelectorText}>
                                    <Text style={styles.infoLabel}>CLIENTE</Text>
                                    <Text style={styles.infoValue}>
                                        {selectedCliente
                                            ? `${selectedCliente.codigo ?? (selectedCliente as any).clientePK?.codigo ?? ''} - ${selectedCliente.nombrecomercial ?? selectedCliente.nombre ?? ''}`
                                            : loadingClientes ? 'Cargando clientes...' : 'Seleccione un cliente...'}
                                    </Text>
                                </View>
                                <Icon
                                    name={showClienteDropdown ? "chevron-up" : "chevron-down"}
                                    size={24}
                                    color="#9CA3AF"
                                />
                            </View>
                        </TouchableOpacity>

                        {showClienteDropdown && (
                            <View style={styles.clienteDropdown}>
                                <View style={styles.clienteSearchWrapper}>
                                    <Icon name="search" size={20} color="#9CA3AF" style={styles.clienteSearchIcon} />
                                    <TextInput
                                        style={styles.clienteSearchInput}
                                        placeholder="Buscar por código o nombre..."
                                        placeholderTextColor="#9CA3AF"
                                        value={clienteSearchText}
                                        onChangeText={setClienteSearchText}
                                        autoCapitalize="none"
                                        autoCorrect={false}
                                    />
                                </View>
                                <ScrollView style={styles.clienteDropdownScroll} nestedScrollEnabled={true} keyboardShouldPersistTaps="handled">
                                    {filteredClientes.length === 0 ? (
                                        <View style={styles.clienteDropdownLoading}>
                                            <Text style={styles.clienteDropdownLoadingText}>
                                                {loadingClientes ? 'Cargando...' : (clienteSearchText.trim() ? 'No hay clientes que coincidan' : 'No hay clientes')}
                                            </Text>
                                        </View>
                                    ) : (
                                        filteredClientes.map((cliente, index) => {
                                            const cCodigo = cliente.codigo ?? (cliente as any).clientePK?.codigo ?? index.toString();
                                            const cNombre = cliente.nombrecomercial ?? cliente.nombre ?? '';
                                            return (
                                                <TouchableOpacity
                                                    key={cCodigo}
                                                    style={[
                                                        styles.clienteDropdownItem,
                                                        (selectedCliente?.codigo ?? (selectedCliente as any)?.clientePK?.codigo) === cCodigo && styles.clienteDropdownItemSelected
                                                    ]}
                                                    onPress={() => {
                                                        setSelectedCliente(cliente);
                                                        setShowClienteDropdown(false);
                                                    }}
                                                >
                                                    <Text style={styles.clienteDropdownItemText}>
                                                        {cCodigo} - {cNombre}
                                                    </Text>
                                                </TouchableOpacity>
                                            );
                                        })
                                    )}
                                </ScrollView>
                            </View>
                        )}
                    </View>
                )}

                {/* Selector de Fechas (Para todos los usuarios) */}
                <View style={styles.clienteSelectorContainer}>
                    <Text style={styles.sectionTitle}>VER PREPEDIDOS DE</Text>
                    <TouchableOpacity
                        style={styles.clienteSelectorButton}
                        onPress={() => {
                            setShowSearch(false);
                            setShowClienteDropdown(false);
                            setShowFechaDropdown(!showFechaDropdown);
                        }}
                    >
                        <View style={styles.clienteSelectorContent}>
                            <View style={[styles.iconCircle, { backgroundColor: '#FCE7F3' }]}>
                                <Icon name="calendar" size={20} color="#DB2777" />
                            </View>
                            <View style={styles.clienteSelectorText}>
                                <Text style={styles.infoLabel}>FECHA</Text>
                                <Text style={styles.infoValue}>{filtroFecha}</Text>
                            </View>
                            <Icon
                                name={showFechaDropdown ? "chevron-up" : "chevron-down"}
                                size={24}
                                color="#9CA3AF"
                            />
                        </View>
                    </TouchableOpacity>

                    {showFechaDropdown && (
                        <View style={styles.clienteDropdown}>
                            <ScrollView style={styles.clienteDropdownScroll} nestedScrollEnabled={true} keyboardShouldPersistTaps="handled">
                                {opcionesFechas.map((opcion) => (
                                    <TouchableOpacity
                                        key={opcion}
                                        style={[
                                            styles.clienteDropdownItem,
                                            filtroFecha === opcion && styles.clienteDropdownItemSelected
                                        ]}
                                        onPress={() => {
                                            setFiltroFecha(opcion);
                                            setShowFechaDropdown(false);
                                        }}
                                    >
                                        <Text style={styles.clienteDropdownItemText}>{opcion}</Text>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        </View>
                    )}
                </View>

                {/* Indicador de búsqueda activa */}
                {(() => {
                    const codClienteActual = paramCodigoCliente || selectedCliente?.codigo || (selectedCliente as any)?.clientePK?.codigo || (!isAdmin ? (user?.codigocliente || user?.codigo) : null);
                    const nombreClienteActual = paramNombreCliente || selectedCliente?.nombrecomercial || selectedCliente?.nombre || resolvedClientName || codClienteActual || '';
                    if (!codClienteActual) return null;
                    return (
                        <View style={styles.buscarContainer}>
                            {loading ? (
                                <View style={styles.buscarResumen}>
                                    <Icon name="sync-outline" size={14} color="#2563EB" />
                                    <Text style={[styles.buscarResumenText, { color: '#2563EB' }]}>
                                        Buscando prepedidos...
                                    </Text>
                                </View>
                            ) : (
                                <View style={styles.buscarResumen}>
                                    <Icon name="information-circle-outline" size={14} color="#6B7280" />
                                    <Text style={styles.buscarResumenText} numberOfLines={1}>
                                        {nombreClienteActual ? `${nombreClienteActual} · ` : ''}{filtroFecha}
                                    </Text>
                                </View>
                            )}
                        </View>
                    );
                })()}

                {/* Lista de pedidos - Cards con scroll */}
                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={true}
                    bounces={true}
                >
                    {loading ? (
                        <Text style={styles.loadingText}>Cargando pedidos...</Text>
                    ) : (
                        currentItems.map((np: any, index: number) => (
                            <View key={`${np.numeroPedido || index}-${np.codigoproducto || index}`} style={styles.card}>

                                {/* Header: Número y Estado */}
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                        <Text style={styles.cardOrderLabel}>
                                            {user?.codigocomercializadora === '0002' ? 'Nro Solicitud:' : 'Nro Prepedido:'}
                                        </Text>
                                        <Text style={styles.cardOrderNumber}>{np.numeroPedido || ''}</Text>
                                    </View>
                                    <View style={{ alignItems: 'flex-end' }}>
                                        <Text style={[styles.cardLabel, { marginBottom: 2 }]}>AUTORIZADO</Text>
                                        {renderStatusPill(np.numeroFactura, !!(np.numeroFactura && np.numeroFactura.trim() && np.numeroFactura.toUpperCase() !== 'NO'))}
                                    </View>
                                </View>

                                <View style={styles.divider} />

                                {/* Producto + Cliente en misma fila */}
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 8 }}>
                                    {/* Cliente - izquierda */}
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                                        <Icon name="person-outline" size={15} color="#6B7280" />
                                        <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', flexShrink: 1 }} numberOfLines={1}>
                                            {np.nombreCliente || np.codigoCliente || ''}
                                        </Text>
                                    </View>
                                    {/* Producto + Galones - derecha */}
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                                        <Icon name="cube-outline" size={15} color="#1565C0" />
                                        <Text style={{ fontSize: 14, fontWeight: '700', color: '#1565C0', textAlign: 'right' }}>
                                            {np.nombreProducto} - {Math.round(Number(np.volumenRequerido || 0))} Galones
                                        </Text>
                                    </View>
                                </View>

                                {/* Fechas */}
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#F9FAFB', padding: 8, borderRadius: 8 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                        <Icon name="calendar-outline" size={14} color="#6B7280" />
                                        <Text style={{ fontSize: 11, fontWeight: '600', color: '#6B7280' }}>GENERADA:</Text>
                                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#111827' }}>{formatGeneradaDate(np.fechaVenta, filtroFecha === 'Hoy')}</Text>
                                    </View>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                        <Icon name="calendar-outline" size={14} color="#6B7280" />
                                        <Text style={{ fontSize: 11, fontWeight: '600', color: '#6B7280' }}>DESPACHO:</Text>
                                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#111827' }}>{formatDespacharDate(np.fechaDespacho, filtroFecha === 'Hoy')}</Text>
                                    </View>
                                </View>

                                {/* Volumen + Botón Autorizar */}
                                <View style={styles.volumenRow}>
                                    {Number(np.volumenAutorizado || 0) > 0 && (
                                        <View style={styles.volumenPillContainer}>
                                            <Text style={styles.volumenLabel}>VOLUMEN AUTORIZADO</Text>
                                            <View style={styles.volumenPill}>
                                                <Icon name="water" size={14} color="#3B82F6" />
                                                <Text style={styles.volumenValue}>
                                                    {Math.round(Number(np.volumenAutorizado || 0))}
                                                </Text>
                                                <Text style={styles.volumenUnit}>Gal.</Text>
                                            </View>
                                        </View>
                                    )}
                                    {!(Number(np.volumenAutorizado || 0) > 0) && !isNumericUser && (
                                        <View style={styles.inputAutorizarContainer}>
                                            <TextInput
                                                style={styles.inputVolumen}
                                                keyboardType="numeric"
                                                placeholder="Ingresar vol."
                                                placeholderTextColor="#9CA3AF"
                                                value={volumenesInput[`${np.numeroPedido}-${np.codigoproducto}`] || ''}
                                                onChangeText={(text) => setVolumenesInput(prev => ({ ...prev, [`${np.numeroPedido}-${np.codigoproducto}`]: text }))}
                                            />
                                            <TouchableOpacity
                                                style={styles.btnAutorizar}
                                                onPress={() => handleAutorizarPedido(np)}
                                            >
                                                <Icon name="checkmark-circle-outline" size={18} color="#FFF" />
                                                <Text style={styles.btnAutorizarText}>Autorizar</Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}
                                </View>
                            </View>
                        ))
                    )}
                </ScrollView>

                <View style={styles.pagination}>
                    <TouchableOpacity
                        onPress={handlePrevPage}
                        disabled={currentPage <= 1}
                        style={[styles.paginationSide, currentPage <= 1 && styles.paginationSideDisabled]}
                    >
                        <Icon name="chevron-back" size={20} color={currentPage <= 1 ? "#9CA3AF" : "#3B82F6"} />
                    </TouchableOpacity>

                    <View style={styles.pageInfoContainer}>
                        <Text style={styles.pageInfoText}>{currentPage}</Text>
                        <Text style={styles.pageInfoDe}>de {totalPages}</Text>
                    </View>

                    <TouchableOpacity
                        onPress={handleNextPage}
                        disabled={currentPage >= totalPages}
                        style={[styles.paginationSide, currentPage >= totalPages && styles.paginationSideDisabled]}
                    >
                        <Icon name="chevron-forward" size={20} color={currentPage >= totalPages ? "#9CA3AF" : "#3B82F6"} />
                    </TouchableOpacity>
                </View>

                {/* Botón generar pedido eliminado */}

                {/* Footer */}
            </View>
        </ScreenWrapper>
    );
};


const styles = StyleSheet.create({
    screen: {
        flex: 1,
        backgroundColor: '#EFF6FF',
    },
    header: {
        paddingHorizontal: 15,
        paddingVertical: 0,
        borderBottomWidth: 1,
        borderBottomColor: '#F3F4F6',
        backgroundColor: '#FFFFFF',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        height: 80,
    },
    headerCenter: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerButtonLeft: {
        position: 'absolute',
        left: 15,
        zIndex: 10,
        padding: 6,
    },
    headerButtonRight: {
        position: 'absolute',
        right: 15,
        zIndex: 10,
        padding: 6,
    },
    headerTitle: {
        fontSize: 12,
        fontWeight: 'bold',
        color: '#9CA3AF',
        textAlign: 'center',
        marginTop: -15,
        letterSpacing: 1,
        textTransform: 'uppercase',
    },

    // Botón Buscar
    buscarContainer: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        gap: 6,
    },
    buscarResumen: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 4,
    },
    buscarResumenText: {
        fontSize: 11,
        color: '#6B7280',
        flex: 1,
    },
    btnBuscar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: '#2563EB',
        borderRadius: 10,
        paddingVertical: 12,
        paddingHorizontal: 20,
        shadowColor: '#2563EB',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.3,
        shadowRadius: 6,
        elevation: 4,
    },
    btnBuscarDisabled: {
        backgroundColor: '#93C5FD',
        shadowOpacity: 0,
        elevation: 0,
    },
    btnBuscarText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
        letterSpacing: 0.5,
    },

    pagination: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 15,
        paddingHorizontal: 20,
        paddingVertical: 14,
        backgroundColor: 'transparent',
    },
    paginationSide: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: '#EFF6FF',
        justifyContent: 'center',
        alignItems: 'center',
        shadowColor: '#3B82F6',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 2,
    },
    paginationSideDisabled: {
        backgroundColor: '#F3F4F6',
        shadowOpacity: 0,
        elevation: 0,
    },
    pageInfoContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    pageInfoText: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: '#3B82F6',
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
        textAlign: 'center',
        lineHeight: 36,
        overflow: 'hidden',
        shadowColor: '#3B82F6',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.3,
        shadowRadius: 4,
        elevation: 3,
    },
    pageInfoDe: {
        fontSize: 14,
        fontWeight: '600',
        color: '#6B7280',
    },
    scroll: {
        flex: 1,
        marginTop: 15,
    },
    scrollContent: {
        paddingHorizontal: 20,
        paddingBottom: 20,
        flexGrow: 1,
    },
    loadingText: {
        textAlign: 'center',
        marginTop: 24,
        fontSize: 15,
        color: '#6B7280',
    },
    card: {
        backgroundColor: '#FFFFFF',
        borderRadius: 16,
        padding: 18,
        marginBottom: 14,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 8,
        elevation: 3,
    },
    cardTopRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 16,
    },
    cardLabel: {
        fontSize: 10,
        fontWeight: '600',
        color: '#9CA3AF',
        letterSpacing: 0.3,
        marginBottom: 4,
    },
    cardLabelGenerada: {
        fontSize: 13,
        fontWeight: '700',
        color: '#000000',
        letterSpacing: 0.4,
        marginBottom: 6,
    },
    cardLabelRight: {
        textAlign: 'right',
    },
    cardOrderRow: {
        flexDirection: 'row' as const,
        alignItems: 'center' as const,
        gap: 6,
        marginBottom: 12,
    },
    cardOrderLabel: {
        fontSize: 12,
        fontWeight: '600' as const,
        color: '#6B7280',
        letterSpacing: 0.3,
    },
    cardOrderNumber: {
        fontSize: 18,
        fontWeight: 'bold' as const,
        color: '#111827',
    },
    divider: {
        height: 1,
        backgroundColor: '#F3F4F6',
        marginBottom: 12,
        marginTop: 4,
    },
    infoRow: {
        flexDirection: 'row' as const,
        justifyContent: 'space-between' as const,
        marginBottom: 12,
        gap: 8,
    },
    infoItem: {
        flex: 1,
    },
    infoItemRight: {
        flex: 1,
        alignItems: 'flex-end' as const,
    },
    infoIconRow: {
        flexDirection: 'row' as const,
        alignItems: 'center' as const,
        gap: 4,
        marginBottom: 3,
    },
    infoLabel: {
        fontSize: 13,
        fontWeight: '700' as const,
        color: '#000000',
        letterSpacing: 0.4,
    },
    infoValue: {
        fontSize: 14,
        fontWeight: '600' as const,
        color: '#1565C0',
    },
    cardDespachar: {
        alignItems: 'flex-end',
    },
    despacharRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    despacharText: {
        fontSize: 14,
        fontWeight: '600',
        color: '#1565C0',
    },
    productInfoRow: {
        marginBottom: 16,
    },
    productDetailText: {
        fontSize: 14,
        fontWeight: '600',
        color: '#1565C0',
    },
    cardStatusRow: {

        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-end',
    },
    pill: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: 20,
        gap: 6,
    },
    pillGreen: {
        backgroundColor: '#D1FAE5',
    },
    pillGray: {
        backgroundColor: '#F3F4F6',
    },
    pillDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    pillDotGreen: {
        backgroundColor: '#059669',
    },
    pillDotGray: {
        backgroundColor: '#9CA3AF',
    },
    pillText: {
        fontSize: 13,
        fontWeight: '600',
        maxWidth: 120,
    },
    pillTextGreen: {
        color: '#047857',
    },
    pillTextGray: {
        color: '#6B7280',
    },
    aboveFooter: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 12,
        backgroundColor: '#EFF6FF',
    },
    footer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 20,
        paddingVertical: 16,
        backgroundColor: '#EFF6FF',
        borderTopWidth: 0,
    },
    footerBrand: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    footerBrandText: {
        fontSize: 10,
        color: '#9CA3AF',
        fontWeight: '600',
    },
    footerBrandName: {
        fontSize: 12,
        fontWeight: 'bold',
        color: '#374151',
    },
    footerLogo: {
        width: 70,
        height: 18,
    },
    fab: {
        width: 56,
        height: 56,
        borderRadius: 28,
        backgroundColor: '#3B82F6',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#3B82F6',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.35,
        shadowRadius: 8,
        elevation: 6,
    },
    productSection: {
        marginBottom: 16,
    },
    productInfoWrapper: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 4,
        backgroundColor: '#F8FAFC',
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderLeftWidth: 3,
        borderLeftColor: '#3B82F6',
    },
    productNameValue: {
        fontSize: 14,
        fontWeight: '700',
        color: '#1F2937',
        flex: 1,
        marginRight: 8,
    },
    productVolumePill: {
        backgroundColor: '#E0F2FE',
        paddingVertical: 4,
        paddingHorizontal: 10,
        borderRadius: 8,
    },
    productVolumeValue: {
        fontSize: 14,
        fontWeight: '800',
        color: '#1565C0',
    },
    productUnitText: {
        fontSize: 11,
        fontWeight: '600',
        color: '#6B7280',
    },
    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#FFFFFF',
        marginHorizontal: 20,
        marginBottom: 12,
        borderRadius: 14,
        paddingHorizontal: 14,
        paddingVertical: 10,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 4,
        elevation: 2,
        borderWidth: 1,
        borderColor: '#E5E7EB',
    },
    searchIcon: {
        marginRight: 8,
    },
    searchInput: {
        flex: 1,
        fontSize: 14,
        color: '#111827',
        padding: 0,
    },
    searchSelectorButton: {
        borderWidth: 1,
        borderColor: '#E5E7EB',
        borderRadius: 16,
        backgroundColor: '#FFFFFF',
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
        marginHorizontal: 20,
        marginBottom: 8,
        zIndex: 10,
    },
    searchSelectorContent: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 15,
    },
    searchSelectorIconCircle: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: '#E0E7FF',
        justifyContent: 'center',
        alignItems: 'center',
    },
    searchSelectorText: {
        flex: 1,
        marginLeft: 15,
    },
    searchSelectorLabel: {
        fontSize: 10,
        fontWeight: '700',
        color: '#9CA3AF',
        letterSpacing: 0.5,
        marginBottom: 2,
    },
    searchSelectorValue: {
        fontSize: 14,
        color: '#374151',
        fontWeight: '500',
    },
    searchDropdown: {
        borderWidth: 1,
        borderColor: '#E5E7EB',
        borderRadius: 16,
        backgroundColor: '#FFFFFF',
        marginHorizontal: 20,
        marginBottom: 12,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 3,
    },
    searchDropdownWrapper: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    searchDropdownIcon: {
        marginRight: 8,
    },
    searchDropdownInput: {
        flex: 1,
        fontSize: 14,
        color: '#111827',
        padding: 0,
        minHeight: 36,
    },
    volumenRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 12,
        gap: 10,
    },
    volumenPillContainer: {
        alignItems: 'flex-start',
    },
    volumenLabel: {
        fontSize: 9,
        fontWeight: '700',
        color: '#9CA3AF',
        letterSpacing: 0.5,
        marginBottom: 4,
        textTransform: 'uppercase',
    },
    volumenPill: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#EFF6FF',
        paddingVertical: 5,
        paddingHorizontal: 10,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#BFDBFE',
        gap: 4,
    },
    volumenValue: {
        fontSize: 16,
        fontWeight: '800',
        color: '#1565C0',
    },
    volumenUnit: {
        fontSize: 11,
        fontWeight: '600',
        color: '#3B82F6',
    },
    inputAutorizarContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flex: 1,
        justifyContent: 'flex-end',
    },
    inputVolumen: {
        borderWidth: 1,
        borderColor: '#D1D5DB',
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 6,
        fontSize: 14,
        color: '#111827',
        backgroundColor: '#FFFFFF',
        width: 100,
        textAlign: 'right',
    },
    btnAutorizar: {
        backgroundColor: '#059669',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 8,
        gap: 5,
    },
    btnAutorizarText: {
        color: '#FFF',
        fontSize: 13,
        fontWeight: '700',
    },
    // Estilos para selector de cliente
    clienteSelectorContainer: {
        paddingHorizontal: 20,
        paddingTop: 15,
        zIndex: 50,
    },
    sectionTitle: {
        fontSize: 12,
        fontWeight: '800',
        color: '#9CA3AF',
        marginBottom: 10,
        letterSpacing: 0.5,
        textTransform: 'uppercase',
    },
    clienteSelectorButton: {
        borderWidth: 1,
        borderColor: '#E5E7EB',
        borderRadius: 16,
        backgroundColor: '#FFFFFF',
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
    },
    clienteSelectorContent: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 10,
    },
    iconCircle: {
        width: 32,
        height: 32,
        borderRadius: 16,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    clienteSelectorText: {
        flex: 1,
    },
    clienteDropdown: {
        borderWidth: 1,
        borderColor: '#E5E7EB',
        borderRadius: 16,
        backgroundColor: '#FFFFFF',
        marginTop: 5,
        maxHeight: 300,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 3,
    },
    clienteSearchWrapper: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#E5E7EB',
    },
    clienteSearchIcon: {
        marginRight: 8,
    },
    clienteSearchInput: {
        flex: 1,
        backgroundColor: '#F9FAFB',
        borderWidth: 0,
        minHeight: 40,
        paddingHorizontal: 10,
        borderRadius: 8,
    },
    clienteDropdownScroll: {
        maxHeight: 240,
    },
    clienteDropdownLoading: {
        padding: 24,
        alignItems: 'center',
        justifyContent: 'center',
    },
    clienteDropdownLoadingText: {
        fontSize: 14,
        color: '#6B7280',
    },
    clienteDropdownItem: {
        padding: 15,
        borderBottomWidth: 1,
        borderBottomColor: '#F3F4F6',
    },
    clienteDropdownItemSelected: {
        backgroundColor: '#E0F2FE',
    },
    clienteDropdownItemText: {
        fontSize: 14,
        color: '#374151',
        fontWeight: '500',
    },
});
