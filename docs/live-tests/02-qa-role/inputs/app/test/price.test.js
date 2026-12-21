import test from 'node:test';
import assert from 'node:assert/strict';
import { discount, tax, total, formatMoney, splitBill } from '../src/price.js';

test('discount 10 percent', () => assert.equal(discount(200, 10), 180));
test('discount rejects over 100', () => assert.throws(() => discount(10, 101), RangeError));
test('tax at 20 percent', () => assert.equal(tax(50, 0.2), 10));
test('total of two items', () => assert.equal(total([{ price: 2.5, qty: 2 }, { price: 1, qty: 3 }]), 8));
test('total of nothing is zero', () => assert.equal(total([]), 0));
test('formatMoney shows two decimals', () => assert.equal(formatMoney(3.5), '$3.50'));
test('formatMoney rounds', () => assert.equal(formatMoney(2.005), '$2.01'));
test('splitBill three ways rounds up to the cent', () => assert.equal(splitBill(10, 3), 3.34));
test('splitBill even', () => assert.equal(splitBill(10, 2), 5));
