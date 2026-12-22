import {method} from "../utils/constant";
import {geminiMsgTemplate, geminiSubtitleBatchMsgTemplate} from "../utils/template";
import {customModelString} from "../utils/option";
import {config} from "@/entrypoints/utils/config";
import {t} from "@/entrypoints/utils/i18n";
import { assertSingleTranslationMessage } from "./types";
import type { TranslationServiceMessage, TranslationServiceResult } from "./types";
import { isSubtitleBatchTranslationMessage, parseSubtitleTranslationContent } from './subtitle'


async function gemini(message: TranslationServiceMessage): Promise<TranslationServiceResult> {
    const isSubtitleBatch = isSubtitleBatchTranslationMessage(message)
    if (!isSubtitleBatch) assertSingleTranslationMessage(message);

    const requestedService = message.service?.trim() || undefined
    const service = requestedService || config.service
    let model = config.model[service] === customModelString ? config.customModel[service] : config.model[service]

    // 判断是否使用代理
    let url: string = config.proxy[service] ?
        config.proxy[service] : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.token[service]}`;

    const resp = await fetch(url, {
        method: method.POST,
        headers: {'Content-Type': 'application/json'},
        body: isSubtitleBatch
            ? requestedService
                ? geminiSubtitleBatchMsgTemplate(message.job, message.fastMode, requestedService)
                : geminiSubtitleBatchMsgTemplate(message.job, message.fastMode)
            : requestedService
                ? geminiMsgTemplate(message.origin, message.targetLang, message.fastMode, message.prompt, message.promptContext, requestedService)
                : message.prompt
                    ? geminiMsgTemplate(message.origin, message.targetLang, message.fastMode, message.prompt)
                    : message.promptContext
                        ? geminiMsgTemplate(message.origin, message.targetLang, message.fastMode, undefined, message.promptContext)
                        : geminiMsgTemplate(message.origin, message.targetLang, message.fastMode),
    });
    if (resp.ok) {
        let result = await resp.json();
        const parts = result?.candidates?.[0]?.content?.parts
        const content = Array.isArray(parts)
            ? parts
                .filter((part: { thought?: boolean; text?: unknown }) => part?.thought !== true && typeof part?.text === 'string')
                .map((part: { text: string }) => part.text)
                .join('')
            : ''
        if (!content.trim()) throw new Error(t('runtime.upstreamNoContent'))
        return isSubtitleBatch
            ? parseSubtitleTranslationContent(content, message.job)
            : content;
    } else {
        console.log(resp)
        throw new Error(t('runtime.translateFailedStatus', { status: resp.status, statusText: resp.statusText, detail: ` body: ${await resp.text()}` }));
    }
}

export default gemini;
