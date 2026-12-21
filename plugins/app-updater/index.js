/* Plugin Capacitor locale «MiaUpdater»: aggiornamento automatico da GitHub
 * Releases. Mia AI non usa un bundler: la UI lo chiama con
 * nativePlugin('MiaUpdater') (js/app-settings.js). Questo file serve solo
 * come punto di ingresso del pacchetto per chi lo importa da npm. */
import { registerPlugin } from '@capacitor/core';

export const MiaUpdater = registerPlugin('MiaUpdater');
