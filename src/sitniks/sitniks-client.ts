import { Injectable } from '@nestjs/common';
import { fetch as proxyFetch, ProxyAgent } from 'undici';

import { appConfig } from '#app/config/app-config.js';
import { isButtonOrLike } from '#app/monitor/bot-texts.js';
import { DIALOG_WINDOW_MS } from '#app/monitor/monitor.constants.js';
import { currentLane } from '#app/sitniks/request-lane.js';
import type {
  ChangeStatusOptions,
  ChatListResponse,
  ChatMessagesResponse,
  ClientMessageOptions,
  HasMessagesOptions,
  LatestMessagesOptions,
  ListChatsOptions,
  SetTagsOptions,
  SitniksChat,
  SitniksMessage,
  SitniksRequest,
} from '#app/sitniks/sitniks.types.js';
import { SitniksError } from '#app/sitniks/sitniks-error.js';
import { msUntilUrgentQuiet, noteUrgentRefusal } from '#app/sitniks/urgent-pressure.js';

const PAGE_SIZE = 50;
const HTTP_TOO_MANY_REQUESTS = 429;

@Injectable()
export class SitniksClient {
  private nextSlotAt = 0;
  private isServing = false;
  private readonly waiting: { resolve: () => void; isHigh: boolean }[] = [];
  private blockedUntil = 0;
  private proxyAgentCache?: ProxyAgent;

  async listChats(options: ListChatsOptions): Promise<SitniksChat[]> {
    const chats: SitniksChat[] = [];
    let isLastPage: boolean;
    do {
      const query = new URLSearchParams({
        status: options.status,
        skip: String(chats.length),
        limit: String(PAGE_SIZE),
      });
      if (options.initialSource) query.set('initialSource', options.initialSource);
      if (options.startDate) query.set('startDate', options.startDate);
      const page = await this.getJson<ChatListResponse>({ method: 'GET', path: '/chats', query });
      chats.push(...page.data);
      isLastPage = page.data.length === 0 || chats.length >= page.count;
    } while (!isLastPage);
    return chats;
  }

  async hasMessages(options: HasMessagesOptions): Promise<boolean> {
    const query = new URLSearchParams({ limit: '1', isComment: String(options.isComment) });
    const path = `/chats/${options.chatId}/messages`;
    const page = await this.getJson<ChatMessagesResponse>({ method: 'GET', path, query });
    return page.data.length > 0;
  }

  /** Newest direct messages first (the API returns the newest message at index 0). */
  async latestMessages(options: LatestMessagesOptions): Promise<SitniksMessage[]> {
    const query = new URLSearchParams({ limit: String(options.limit) });
    const path = `/chats/${options.chatId}/messages`;
    const page = await this.getJson<ChatMessagesResponse>({ method: 'GET', path, query });
    return page.data;
  }

  /** The newest direct message of the chat (public comments are not looked at). */
  async newestDirectMessage(chatId: string): Promise<SitniksMessage | undefined> {
    const query = new URLSearchParams({ limit: '1', isComment: 'false' });
    const page = await this.getJson<ChatMessagesResponse>({ method: 'GET', path: `/chats/${chatId}/messages`, query });
    return page.data[0];
  }

  /** True if the client wrote a live direct message in the last 24 hours; our messages and bot button presses are ignored. */
  async hasClientMessage(options: ClientMessageOptions): Promise<boolean> {
    const path = `/chats/${options.chatId}/messages`;
    const cutoff = Date.now() - DIALOG_WINDOW_MS;
    let skip = 0;
    let page: ChatMessagesResponse;
    let isInsideWindow: boolean;
    do {
      const query = new URLSearchParams({ limit: String(PAGE_SIZE), skip: String(skip) });
      page = await this.getJson<ChatMessagesResponse>({ method: 'GET', path, query });
      const recent = page.data.filter((message) => Date.parse(message.createdAt) >= cutoff);
      if (recent.some((message) => this.isLiveClientMessage(message, options.userId))) return true;
      skip += page.data.length;
      isInsideWindow = recent.length === page.data.length;
    } while (page.data.length === PAGE_SIZE && isInsideWindow);
    return false;
  }

  /** Replaces the whole tag list of the chat, so pass the existing tags too. */
  async setChatTags(options: SetTagsOptions): Promise<void> {
    await this.send({
      method: 'PUT',
      path: `/chats/${options.chatId}`,
      body: JSON.stringify({ tags: options.tags }),
    });
  }

  async changeChatStatus(options: ChangeStatusOptions): Promise<void> {
    await this.send({
      method: 'PATCH',
      path: `/chats/${options.chatId}/status`,
      body: JSON.stringify({ status: options.status }),
    });
  }

  protected async getJson<T>(request: SitniksRequest): Promise<T> {
    const response = await this.send(request);
    return (await response.json()) as T;
  }

  /** After a 429 we wait out the block and repeat the request (maxAttempts() times in all), so a pass is not lost halfway. */
  private async send(request: SitniksRequest): Promise<Response> {
    let response = await this.sendOnce(request);
    for (let attempt = 1; attempt < this.maxAttempts() && response.status === HTTP_TOO_MANY_REQUESTS; attempt += 1) {
      this.noteRefusal();
      response = await this.sendOnce(request);
    }
    if (response.status === HTTP_TOO_MANY_REQUESTS) this.noteRefusal();
    return this.ensureOk(response, request);
  }

  private noteRefusal(): void {
    this.blockedUntil = Date.now() + appConfig.rateLimitPauseMs;
    if (!this.isBackground()) noteUrgentRefusal();
  }

  private async sendOnce(request: SitniksRequest): Promise<Response> {
    await this.waitUntilUnblocked();
    await this.yieldToUrgentJobs();
    await this.waitTurn();
    const url = new URL(appConfig.sitniksBaseUrl + request.path);
    if (request.query) url.search = request.query.toString();
    return this.fetchWithTimeout(url, request);
  }

  private ensureOk(response: Response, request: SitniksRequest): Response {
    if (response.ok) return response;
    throw new SitniksError(`${request.method} ${request.path} failed with ${response.status}`, response.status);
  }

  /**
   * A hanging CRM must not freeze our checks: give up after requestTimeoutMs.
   * If the proxy does not answer, the request goes straight from the server instead of being lost.
   */
  private async fetchWithTimeout(url: URL, request: SitniksRequest): Promise<Response> {
    const agent = this.proxyAgent();
    try {
      return await this.fetchOnce({ url, request, agent });
    } catch {
      if (agent) return this.fetchDirect(url, request);
      throw this.connectionError(request);
    }
  }

  private async fetchDirect(url: URL, request: SitniksRequest): Promise<Response> {
    try {
      return await this.fetchOnce({ url, request });
    } catch {
      throw this.connectionError(request);
    }
  }

  private async fetchOnce(options: { url: URL; request: SitniksRequest; agent?: ProxyAgent }): Promise<Response> {
    const { url, request, agent } = options;
    const init = {
      method: request.method,
      headers: {
        Authorization: `Bearer ${this.apiKey()}`,
        'Content-Type': 'application/json',
      },
      body: request.body,
      signal: AbortSignal.timeout(appConfig.requestTimeoutMs),
    };
    if (!agent) return fetch(url, init);
    return (await proxyFetch(url, { ...init, dispatcher: agent })) as unknown as Response;
  }

  private connectionError(request: SitniksRequest): SitniksError {
    return new SitniksError(`${request.method} ${request.path} timed out or failed to connect`, 0);
  }

  private proxyAgent(): ProxyAgent | undefined {
    const proxyUrl = this.proxyUrl();
    if (!proxyUrl) return undefined;
    this.proxyAgentCache ??= new ProxyAgent(proxyUrl);
    return this.proxyAgentCache;
  }

  protected apiKey(): string {
    return appConfig.sitniksApiKey;
  }

  /** The proxy of this client; without one, requests go straight from the server. */
  protected proxyUrl(): string | undefined {
    return appConfig.sitniksProxyUrl;
  }

  /** How many times a request is sent when Sitniks keeps answering 429. */
  protected maxAttempts(): number {
    return 2;
  }

  /** A background client steps aside while the urgent jobs are being refused with 429. */
  protected isBackground(): boolean {
    return false;
  }

  /** The pause between two requests of this client. */
  protected gapMs(): number {
    return appConfig.requestGapMs;
  }

  private isLiveClientMessage(message: SitniksMessage, userId: string): boolean {
    return message.sentBy === userId && !isButtonOrLike(message);
  }

  private async yieldToUrgentJobs(): Promise<void> {
    if (!this.isBackground()) return;
    let waitMs = msUntilUrgentQuiet(appConfig.backgroundYieldMs);
    while (waitMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
      waitMs = msUntilUrgentQuiet(appConfig.backgroundYieldMs);
    }
  }

  private async waitUntilUnblocked(): Promise<void> {
    const waitMs = this.blockedUntil - Date.now();
    if (waitMs <= 0) return;
    await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
  }

  /** Joins the queue of requests; urgent ("high") requests are served before background ("low") ones. */
  private waitTurn(): Promise<void> {
    const isHigh = currentLane() === 'high';
    return new Promise<void>((resolve) => {
      this.waiting.push({ resolve, isHigh });
      void this.serveQueue();
    });
  }

  private async serveQueue(): Promise<void> {
    if (this.isServing) return;
    this.isServing = true;
    while (this.waiting.length > 0) {
      await this.sleepUntilFreeSlot();
      const highIndex = this.waiting.findIndex((waiter) => waiter.isHigh);
      const [next] = this.waiting.splice(Math.max(highIndex, 0), 1);
      this.nextSlotAt = Date.now() + this.gapMs();
      next.resolve();
    }
    this.isServing = false;
  }

  private async sleepUntilFreeSlot(): Promise<void> {
    const waitMs = this.nextSlotAt - Date.now();
    if (waitMs <= 0) return;
    await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
  }
}
