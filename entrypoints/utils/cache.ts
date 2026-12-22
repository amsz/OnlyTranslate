import { customModelString, services, servicesType } from "./option";
import { config } from "@/entrypoints/utils/config";
import { REQUEST_POLICY_VERSION } from './modelCapabilities'
import {
    normalizeTranslationPromptContext,
    TRANSLATION_PROMPT_POLICY_VERSION,
    type TranslationPromptContextInput,
} from './translationPrompt'

const prefix = "flcache_"; // fluent read cache
const MAX_MEMORY_CACHE_ENTRIES = 500;
const MAX_RAW_KEY_MESSAGE_LENGTH = 120;
const memoryCache = new Map<string, string>();

function setMemoryCache(key: string, value: string): void {
    if (memoryCache.has(key)) memoryCache.delete(key);
    memoryCache.set(key, value);
    if (memoryCache.size > MAX_MEMORY_CACHE_ENTRIES) {
        const oldestKey = memoryCache.keys().next().value;
        if (oldestKey !== undefined) memoryCache.delete(oldestKey);
    }
}

function getMemoryCache(key: string): string | undefined {
    const cached = memoryCache.get(key);
    if (cached === undefined) return undefined;
    memoryCache.delete(key);
    memoryCache.set(key, cached);
    return cached;
}

function safeStorageGet(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function safeStorageRemove(key: string): void {
    try {
        localStorage.removeItem(key);
    } catch {
        // 忽略沙箱/隐私模式下的存储异常
    }
}

function compactMessageKey(message: string): string {
    if (message.length <= MAX_RAW_KEY_MESSAGE_LENGTH) return message;
    return `h_${message.length}_${hashString(message)}_${hashString(message.slice(0, 64))}_${hashString(message.slice(-64))}`;
}

// 构建缓存 key
function hashString(value: string): string {
    let hash = 2166136261
    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index)
        hash = Math.imul(hash, 16777619)
    }
    return (hash >>> 0).toString(36)
}

function usesContextAwareCache(service: string): boolean {
    return servicesType.isAI(service) || service === services.deepL
}

function buildContextFingerprint(context: TranslationPromptContextInput): string {
    return hashString(JSON.stringify(normalizeTranslationPromptContext(context)))
}

function buildKey(message: string, targetLang = config.to, context?: TranslationPromptContextInput) {
    const { service, model, to, style, customModel } = config;
    const provider = service.startsWith('custom_')
        ? config.customProviders?.find(item => item.id === service)
        : undefined
    const selectedModel = provider
        ? provider.model === customModelString ? provider.customModel : provider.model
        : model[service] === customModelString ? customModel[service] : model[service];
    // 前缀_服务_模型_目标语言_消息
    const parts = [prefix, style, service, selectedModel, targetLang || to, compactMessageKey(message)]
    if (servicesType.isAI(service)) parts.splice(1, 0, REQUEST_POLICY_VERSION)
    if (usesContextAwareCache(service)) {
        parts.splice(1, 0, TRANSLATION_PROMPT_POLICY_VERSION, buildContextFingerprint(context))
    }
    return parts.join('_');
}

export const cache = {
    // 存入缓存并设置过期时间
    set<T>(set: Set<T>, key: T, expire: number) {
        // 如果禁用缓存，则不执行任何操作
        if (!config.useCache) return;
        
        set.add(key);
        if (expire >= 0) {
            setTimeout(() => set.delete(key), expire);
        }
    },

    // local 系列为特化的缓存方法，用于操作翻译缓存
    localSet(key: string, value: string, targetLang = config.to, context?: TranslationPromptContextInput) {
        // 如果禁用缓存，则不执行任何操作
        if (!config.useCache) return;

        const storageKey = buildKey(key, targetLang, context);
        setMemoryCache(storageKey, value);
        try {
            localStorage.setItem(storageKey, value);
        } catch (error) {
            // 配额满时尝试清理本插件缓存后重试一次；失败则降级保留内存缓存，避免中断翻译。
            if (error instanceof DOMException && error.name === 'QuotaExceededError') {
                this.clean();
                setMemoryCache(storageKey, value);
                try {
                    localStorage.setItem(storageKey, value);
                } catch {
                    // 静默降级为内存缓存
                }
            }
        }
    },

    localSetDual(key: string, value: string, targetLang = config.to, context?: TranslationPromptContextInput) {
        // 如果禁用缓存，则不执行任何操作
        if (!config.useCache) return;
        
        this.localSet(value, key, targetLang, context);
        this.localSet(key, value, targetLang, context);
    },

    localGet(origin: string, targetLang = config.to, context?: TranslationPromptContextInput) {
        // 如果禁用缓存，则始终返回 null
        if (!config.useCache) return null;

        const storageKey = buildKey(origin, targetLang, context);
        const memoryHit = getMemoryCache(storageKey);
        if (memoryHit !== undefined) return memoryHit;

        const stored = safeStorageGet(storageKey);
        if (stored !== null) setMemoryCache(storageKey, stored);
        return stored;
    },

    localRemove(origin: string, targetLang = config.to, context?: TranslationPromptContextInput) {
        const key = buildKey(origin, targetLang, context);
        const result = getMemoryCache(key) ?? safeStorageGet(key);
        memoryCache.delete(key);
        safeStorageRemove(key);
        if (result) {
            const reverseKey = buildKey(result, targetLang, context);
            memoryCache.delete(reverseKey);
            safeStorageRemove(reverseKey);
        }
    },

    // 24h 清理一次缓存（每次页面打开即 main.js 时都应该调用）
    cleaner() {
        const lastSessionTimestamp = safeStorageGet('flLastSessionTimestamp');
        const currentTime = Date.now();

        if (!lastSessionTimestamp || currentTime - parseInt(lastSessionTimestamp) > 24 * 3600000) {
            this.clean();
            try {
                localStorage.setItem('flLastSessionTimestamp', currentTime.toString());
            } catch {
                // 忽略存储异常
            }
        }
    },

    // 清除当前 url.host 的翻译缓存
    clean() {
        memoryCache.clear();
        try {
            const keysToDelete: string[] = [];
            // 收集所有要删除的键
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && key.startsWith(prefix)) keysToDelete.push(key);
            }
            // 批量删除
            keysToDelete.forEach(key => localStorage.removeItem(key));
        } catch {
            // 忽略存储异常
        }
    }
};

// 用于节点序列化
export function stringifyNode(node: Node): string {
    const serializer = new XMLSerializer();
    let outerHTML = serializer.serializeToString(node);
    // 移除多余的空白符
    return outerHTML.replace(/\s{2,}/g, ' ').trim();
}
