import {method, urls} from "../utils/constant";
import {commonBatchMsgTemplate, commonMsgTemplate, commonSubtitleBatchMsgTemplate} from "../utils/template";
import {config} from "@/entrypoints/utils/config";
import {contentPostHandler} from "@/entrypoints/utils/check";
import { services } from "../utils/option";
import { t } from "@/entrypoints/utils/i18n";
import type { TranslationServiceMessage, TranslationServiceResult } from "./types";
import { isBatchTranslationMessage, logBatchTranslationRequest, parseBatchTranslationContent } from "./batch";
import {
    isSubtitleBatchTranslationMessage,
    parseSubtitleTranslationContent,
} from './subtitle'
import { resolveCustomProviderEndpoint } from '@/entrypoints/utils/providerEndpoint'
import { fetchWithCustomProviderCompatibility } from '@/entrypoints/utils/providerCompatibility'

async function common(message: TranslationServiceMessage): Promise<TranslationServiceResult> {
    try {
        const requestedService = message.service?.trim() || undefined;
        const service = requestedService || config.service;
        let token = config.token[service] || "";
        let url = config.proxy[service] || urls[service];
        const customProvider = service.startsWith('custom_')
            ? config.customProviders?.find(p => p.id === service)
            : undefined;
        
        // 从 customProviders 动态获取
        if (customProvider) {
            token = customProvider.token || "";
            url = resolveCustomProviderEndpoint(customProvider);
        }

        const headers = new Headers({
            'Content-Type': 'application/json'
        });
        
        if (token) {
            headers.append('Authorization', `Bearer ${token}`);
        }

        if(service === services.openrouter){
            headers.append('HTTP-Referer', 'https://github.com/airhunter/OnlyTranslate');
            headers.append('X-Title', 'OnlyTranslate');
        }

        const isSubtitleBatch = isSubtitleBatchTranslationMessage(message)
        const isBatch = isBatchTranslationMessage(message);
        if (isSubtitleBatch) {
            logBatchTranslationRequest(service, message.job.entries
                .filter(entry => entry.role === 'target')
                .map(entry => entry.text))
        }
        if (isBatch) {
            logBatchTranslationRequest(service, message.origins);
        }

        const resp = await fetchWithCustomProviderCompatibility(customProvider, url, {
            method: method.POST,
            headers,
            body: isSubtitleBatch
                ? requestedService
                    ? commonSubtitleBatchMsgTemplate(message.job, message.fastMode, requestedService)
                    : commonSubtitleBatchMsgTemplate(message.job, message.fastMode)
                : isBatch
                    ? requestedService
                        ? commonBatchMsgTemplate(message.origins, message.targetLang, message.fastMode, message.promptContext, requestedService)
                        : message.promptContext
                            ? commonBatchMsgTemplate(message.origins, message.targetLang, message.fastMode, message.promptContext)
                            : commonBatchMsgTemplate(message.origins, message.targetLang, message.fastMode)
                    : requestedService
                        ? commonMsgTemplate(message.origin, message.targetLang, message.fastMode, message.prompt, message.promptContext, requestedService)
                        : message.prompt
                            ? commonMsgTemplate(message.origin, message.targetLang, message.fastMode, message.prompt)
                            : message.promptContext
                                ? commonMsgTemplate(message.origin, message.targetLang, message.fastMode, undefined, message.promptContext)
                                : commonMsgTemplate(message.origin, message.targetLang, message.fastMode)
        });

        if (!resp.ok) {
            throw new Error(t('runtime.translateFailedStatus', { status: resp.status, statusText: resp.statusText, detail: ` body: ${await resp.text()}` }));
        }

        const result = await resp.json();
        const content = result.choices[0].message.content;
        if (isSubtitleBatch) return parseSubtitleTranslationContent(content, message.job)
        return isBatch
            ? parseBatchTranslationContent(content, message.origins.length)
            : contentPostHandler(content);
    } catch (error) {
        console.error('API调用失败:', error);
        throw error;
    }
}

export default common;
