import { isAcknowledgement } from '#app/monitor/closing-replies.js';
import { needsChoiceFromBot, needsChoiceFromNew } from '#app/monitor/instagram-rules.js';
import type { SitniksMessage } from '#app/sitniks/sitniks.types.js';

type Line = [from: 'client' | 'manager' | 'page', text: string];

const USER_ID = 'client-1';
const NOW_MS = Date.parse('2026-12-24T13:00:00Z');
const MINUTE_MS = 60_000;

const PRESS: Line = ['client', 'Дізнатись ціну'];
const PRICE: Line = ['page', 'Вітаю💛 Гарний вибір! Вартість - 3 950 грн'];
const PHOTO_QUESTION: Line = ['page', 'Сумочка натуральна шкіра, вартість 4200 грн. Надіслати більше фото?'];
const FAREWELL: Line = ['manager', 'Якщо у вас будуть ще питання - з радістю Вас проконсультуємо❤️'];

/** The lines go from the oldest to the newest, one minute apart; the rules get them newest first. */
function buildDialog(lines: Line[]): SitniksMessage[] {
  return lines
    .map(([from, text], index) => ({
      sentBy: from === 'client' ? USER_ID : 'page-1',
      managerName: from === 'manager' ? 'Manager' : undefined,
      text,
      createdAt: new Date(NOW_MS - (lines.length - index) * MINUTE_MS).toISOString(),
    }))
    .reverse();
}

function isMoved(lines: Line[]): boolean {
  return needsChoiceFromBot({ messages: buildDialog(lines), userId: USER_ID, nowMs: NOW_MS });
}

describe('isAcknowledgement', () => {
  it.each(['Ок', 'Ok!', 'Добре', 'Зрозуміло.', 'Гаразд', 'Хорошо', 'Понятно', 'Ок, добре 👍🏻', '❤️', '🙂🙂', ':)'])('is true for "%s"', (text) => {
    expect(isAcknowledgement(text)).toBe(true);
  });

  it.each(['Так', 'Ок?', 'Добре, чорну', 'Хорошо, покажіть фото', '+', '2', '...', '', undefined])('is false for "%s"', (text) => {
    expect(isAcknowledgement(text)).toBe(false);
  });
});

describe('a chat that ended with thanks or a refusal stays where it is', () => {
  const cases: { name: string; lines: Line[] }[] = [
    { name: 'thanks, farewell, "Ок", thanks', lines: [PRICE, ['client', 'Спасибо'], FAREWELL, ['client', 'Ок'], ['client', 'Спасибо']] },
    { name: 'thanks, farewell, "Ок"', lines: [PRICE, ['client', 'Спасибо'], FAREWELL, ['client', 'Ок']] },
    { name: 'a refusal, farewell, "Добре, дякую"', lines: [PHOTO_QUESTION, ['client', 'Дякую, не треба'], FAREWELL, ['client', 'Добре, дякую']] },
    { name: 'thanks twice', lines: [PRICE, ['client', 'Дякую'], FAREWELL, ['client', 'Дякую']] },
    { name: 'a refusal, then a smile', lines: [PHOTO_QUESTION, ['client', 'Ні, дякую'], ['client', '❤️']] },
    { name: 'only a farewell before "Зрозуміло"', lines: [PRESS, PRICE, FAREWELL, ['client', 'Зрозуміло']] },
    { name: 'several acknowledgements in a row', lines: [PRICE, ['client', 'Дякую'], FAREWELL, ['client', 'Ок'], ['client', 'Добре'], ['client', '👍']] },
    { name: '"Поки думаю" after the question', lines: [PHOTO_QUESTION, ['client', 'Поки думаю']] },
  ];

  it.each(cases)('$name', ({ lines }) => {
    expect(isMoved(lines)).toBe(false);
  });

  it('also in "Новий" after the price button', () => {
    const messages = buildDialog([PRESS, PRICE, ['client', 'Дякую'], ['client', 'Ок']]);
    expect(needsChoiceFromNew({ messages, userId: USER_ID, nowMs: NOW_MS })).toBe(false);
  });
});

describe('a live reply still moves the chat', () => {
  const cases: { name: string; lines: Line[] }[] = [
    { name: '"Так" to the photo question', lines: [PHOTO_QUESTION, ['client', 'Так']] },
    { name: '"Ок" to the photo question', lines: [PHOTO_QUESTION, ['client', 'Ок']] },
    { name: '"Добре" to the photo question, a photo came after it', lines: [PHOTO_QUESTION, ['page', ''], ['client', 'Добре']] },
    { name: 'thanks, a new question, "Ок"', lines: [PRICE, ['client', 'Дякую'], PHOTO_QUESTION, ['client', 'Ок']] },
    { name: 'a farewell together with a question', lines: [PRICE, FAREWELL, ['manager', 'Можливо, надіслати ще фото?'], ['client', 'Добре']] },
    { name: 'an agreement first, thanks later', lines: [PHOTO_QUESTION, ['client', 'Ок'], ['manager', 'Ось фото'], ['client', 'Дякую']] },
    { name: 'thanks, then a question', lines: [PRICE, ['client', 'Дякую'], FAREWELL, ['client', 'А є чорна?']] },
    { name: 'thanks, then a request for a photo', lines: [PRICE, ['client', 'Дякую'], ['client', 'Покажіть ще фото']] },
    { name: 'thanks, then a size', lines: [PRICE, ['client', 'Дякую'], FAREWELL, ['client', 'Потрібен більший розмір']] },
    { name: 'a live message, then "Ок" to the farewell', lines: [PRICE, ['client', 'Є бежева'], FAREWELL, ['client', 'Ок']] },
    { name: '"Ок" with nothing closed before it', lines: [PRICE, ['client', 'Ок']] },
    { name: 'thanks before a new press of the price button', lines: [PRICE, ['client', 'Дякую'], PRESS, PRICE, ['client', 'Ок']] },
  ];

  it.each(cases)('$name', ({ lines }) => {
    expect(isMoved(lines)).toBe(true);
  });
});
