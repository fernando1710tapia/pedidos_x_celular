import axios, { AxiosResponse } from "axios";
import { Linking, Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import { API_CONFIG } from "../../constants/Config";
import { EnvioNotaPedidoInterface, GlobalServiceInterface } from "../../types"; // Asegúrate de importar la interfaz correcta

// const crearNotaPedido = {
//     postNotaPedido: async <T>(body: EnvioNotaPedidoInterface ): Promise<any> => {
//         try {
//             const url = `${API_CONFIG.BASE_URL}/ec.com.infinity.modelo.notapedido`; // URL correcta

//             //const queryString = new URLSearchParams(queryParams).toString();
//             //const fullUrl = queryString ? `${url}?${queryString}` : url;

//             //console.error('FT-ProductoServices::URL FINAL LLAMADA:', fullUrl);
//             //console.error('FT-ProductoServices::PARAMETROS:', queryParams);

//             const response: AxiosResponse<T> = await axios.post(url, body, {
//                 timeout: API_CONFIG.TIMEOUT,
//                 headers: API_CONFIG.HEADERS,
//             });

//             return response.data;
//         } catch (error) {
//             console.error("Error al enviar la Nota de Pedido:", error);
//             throw error;
//         }
//     },
// };

//FT:: metodo cambiado 20260203

const crearNotaPedido = {
    postNotaPedido: async <T>(
        body: EnvioNotaPedidoInterface
    ): Promise<T> => {
        const url = `${API_CONFIG.BASE_URL}/ec.com.infinity.modelo.notapedido`;
        return sendPostRequest<T>(url, body);
    },

    crearSolicitud: async <T>(
        body: EnvioNotaPedidoInterface
    ): Promise<T> => {
        const url = `${API_CONFIG.BASE_URL}/ec.com.infinity.modelo.notapedido/crearSolicitud`;
        return sendPostRequest<T>(url, body);
    },

    crearyenviar: async <T>(
        body: EnvioNotaPedidoInterface
    ): Promise<T> => {
        const url = `${API_CONFIG.BASE_URL}/ec.com.infinity.modelo.notapedido/crearyenviar`;
        return sendPostRequest<T>(url, body);
    },

    enviarPetroecuador: async <T>(
        payload: {
            codigoabastecedora: string;
            codigocomercializadora: string;
            numero: string;
            cadena: string;
        }
    ): Promise<T> => {
        const url = `${API_CONFIG.BASE_URL}/ec.com.infinity.modelo.notapedido/envio`;
        return sendPostRequest<T>(url, payload);
    },
};

const sendPostRequest = async <T>(url: string, body: any): Promise<T> => {
    try {
        const response: AxiosResponse<T> = await axios.post(
            url,
            body,
            {
                timeout: API_CONFIG.TIMEOUT,
                headers: API_CONFIG.HEADERS,
            }
        );
        return response.data;
    } catch (error: any) {
        throw error;
    }
};


//
const getListasNotasPedido: GlobalServiceInterface = {
    getResource: async <T>(resource: string, id: string = '', queryParams: Record<string, any> = {}): Promise<T> => {
        try {
            const url = `${API_CONFIG.BASE_URL}/${resource}`;
            const response: AxiosResponse<T> = await axios.get(url, {
                params: queryParams,
                timeout: API_CONFIG.TIMEOUT,
                headers: API_CONFIG.HEADERS,
            });
            return response.data;
        } catch (error) {
            console.error('FT:.-getListasNotasPedido-Error fetching data:', error);
            throw error;
        }
    },
};


const isPdfMagicHeader = (bytes: Uint8Array): boolean =>
    bytes.length >= 4 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46;   // F

const extractBase64PdfFromJson = (textContent: string): string => {
    let parsed: any;
    try {
        parsed = JSON.parse(textContent);
    } catch {
        throw new Error("El servidor no devolvió un archivo PDF válido.");
    }

    if (parsed?.statusCode && Number(parsed.statusCode) !== 200) {
        throw new Error(parsed?.errorMessage || parsed?.developerMessage || `Error ${parsed.statusCode}`);
    }

    const candidate = Array.isArray(parsed?.retorno)
        ? parsed.retorno[0]
        : (parsed?.retorno ?? parsed?.pdf ?? parsed?.archivo);

    if (typeof candidate !== "string" || candidate.trim().length === 0) {
        throw new Error("El servidor no devolvió contenido PDF.");
    }

    return candidate.trim().replace(/^data:application\/pdf;base64,/i, "");
};

/**
 * Descarga y abre el reporte PDF Jasper de una Nota de Pedido.
 * GET ${API_CONFIG.BASE_URL}/ec.com.infinity.modelo.notapedido/imprimirnotapedido?codigocomercializadora=...&numero=...
 * Soporta respuesta binaria (application/pdf) y respuesta JSON ApiResponse con Base64.
 */
const imprimirNotaPedido = async (
    codigocomercializadora: string,
    numero: string
): Promise<void> => {
    const codComer = codigocomercializadora.trim();
    const numPedido = numero.trim();
    const url = axios.getUri({
        url: `${API_CONFIG.BASE_URL}/ec.com.infinity.modelo.notapedido/imprimirnotapedido`,
        params: {
            codigocomercializadora: codComer,
            numero: numPedido,
        },
    });

    console.log("FT::imprimirNP URL:", url);

    if (Platform.OS === "web") {
        try {
            const response = await axios.get<ArrayBuffer>(url, {
                responseType: "arraybuffer",
                timeout: 25000,
                headers: {
                    Accept: "application/pdf, application/json, */*",
                },
            });

            let pdfBytes = new Uint8Array(response.data);
            if (!isPdfMagicHeader(pdfBytes)) {
                const text = new TextDecoder("utf-8").decode(pdfBytes);
                const b64 = extractBase64PdfFromJson(text);
                const binStr = window.atob(b64);
                pdfBytes = new Uint8Array(binStr.length);
                for (let i = 0; i < binStr.length; i++) {
                    pdfBytes[i] = binStr.charCodeAt(i);
                }
            }

            const blob = new Blob([pdfBytes], { type: "application/pdf" });
            const blobUrl = URL.createObjectURL(blob);
            const opened = window.open(blobUrl, "_blank");
            if (!opened) {
                const link = document.createElement("a");
                link.href = blobUrl;
                link.download = `reporteNotaPedido_${numPedido}.pdf`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            }
            return;
        } catch (error: any) {
            // Si en navegador local falló solo por CORS sin respuesta HTTP, abrir la URL GET directa en nueva pestaña
            if (!error?.response && typeof window !== "undefined") {
                console.warn("FT::imprimirNP Web fallback a window.open directo:", error?.message);
                window.open(url, "_blank");
                return;
            }
            console.error("FT::imprimirNP ERROR Web:", error?.response?.status, error?.message);
            throw error;
        }
    }

    const safeNumero = numPedido.replace(/[^a-zA-Z0-9_-]/g, "") || "pedido";
    const targetFile = new File(Paths.cache, `reporteNotaPedido_${safeNumero}.pdf`);

    try {
        const downloadedFile = await File.downloadFileAsync(url, targetFile, {
            idempotent: true,
            headers: {
                Accept: "application/pdf, application/json, */*",
            },
        });

        const rawBytes = await downloadedFile.bytes();
        if (!isPdfMagicHeader(rawBytes)) {
            const textContent = await downloadedFile.text();
            console.log("FT::imprimirNP Respuesta texto:", textContent.substring(0, 200));
            const base64Pdf = extractBase64PdfFromJson(textContent);
            await downloadedFile.write(base64Pdf, { encoding: "base64" });
        }

        console.log("FT::imprimirNP PDF descargado en:", downloadedFile.uri);

        const canPreview = await downloadedFile.canPreview({ mimeType: "application/pdf" });
        if (canPreview) {
            await downloadedFile.preview({
                title: `Nota de Pedido ${numPedido}`,
                mimeType: "application/pdf",
            });
        } else {
            await Linking.openURL(url);
        }
    } catch (error: any) {
        console.error("FT::imprimirNP ERROR:", error?.message ?? error);
        throw error;
    }
};

export { crearNotaPedido, getListasNotasPedido, imprimirNotaPedido }
