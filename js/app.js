// Constants
const STORAGE_KEY = 'expense-app-state';
const CATEGORIES = ['Food', 'Transport', 'Fun'];

// State
const state = {
  transactions: [],    // Transaction[]
  spendingLimit: null, // number | null
  sortOrder: null,     // 'asc' | 'desc' | null
  activeView: 'main',  // 'main' | 'monthly'
};

// Persistence
function persistState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    transactions: state.transactions,
    spendingLimit: state.spendingLimit,
  }));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.transactions)) state.transactions = parsed.transactions;
    if (typeof parsed.spendingLimit === 'number' || parsed.spendingLimit === null) {
      state.spendingLimit = parsed.spendingLimit;
    }
  } catch (e) {
    console.warn('Failed to load state:', e);
    state.transactions = [];
    state.spendingLimit = null;
  }
}

// ID Generation
function generateId() {
  return (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// Transaction Logic
function addTransaction(name, amount, category) {
  state.transactions.push({
    id: generateId(),
    name,
    amount: parseFloat(amount),
    category,
    date: new Date().toISOString().slice(0, 10),
  });
  persistState();
  renderAll();
}

function deleteTransaction(id) {
  state.transactions = state.transactions.filter(t => t.id !== id);
  persistState();
  renderAll();
}

// Balance
function computeBalance(transactions) {
  return transactions.reduce((sum, t) => sum + t.amount, 0);
}

function isTotalOverLimit() {
  return state.spendingLimit !== null && computeBalance(state.transactions) > state.spendingLimit;
}

function renderBalance() {
  const el = document.getElementById('balance');
  el.textContent = `$${computeBalance(state.transactions).toFixed(2)}`;
  el.classList.toggle('over-limit', isTotalOverLimit());
}

// Form
function renderForm() {
  const form = document.getElementById('transaction-form');
  form.onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('item-name').value.trim();
    const amountRaw = document.getElementById('item-amount').value;
    const category = document.getElementById('item-category').value;
    const errorEl = document.getElementById('form-error');

    if (!name || !amountRaw || parseFloat(amountRaw) <= 0 || !category) {
      errorEl.textContent = 'Please fill in all fields with valid values.';
      return;
    }
    errorEl.textContent = '';
    addTransaction(name, amountRaw, category);
    form.reset();
  };
}

// Transaction List
function getSortedTransactions() {
  const txns = [...state.transactions];
  if (state.sortOrder === 'asc') txns.sort((a, b) => a.amount - b.amount);
  else if (state.sortOrder === 'desc') txns.sort((a, b) => b.amount - a.amount);
  return txns;
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderTransactionList() {
  const list = document.getElementById('transaction-list');
  const txns = getSortedTransactions();

  if (txns.length === 0) {
    list.innerHTML = '<li class="empty-state">No transactions yet.</li>';
    return;
  }

  list.innerHTML = txns.map(t => `
    <li class="transaction-item" data-id="${t.id}">
      <span class="t-name">${escapeHtml(t.name)}</span>
      <span class="t-category">${escapeHtml(t.category)}</span>
      <span class="t-amount">$${t.amount.toFixed(2)}</span>
      <button class="btn-delete" aria-label="Delete ${escapeHtml(t.name)}">&#x2715;</button>
    </li>`).join('');

  list.querySelectorAll('.btn-delete').forEach(btn => {
    btn.addEventListener('click', () => {
      deleteTransaction(btn.closest('.transaction-item').dataset.id);
    });
  });
}

// Sort Control
function renderSortButton() {
  const btn = document.getElementById('btn-sort');
  btn.textContent = `Sort by Amount ${state.sortOrder === 'asc' ? '↑' : state.sortOrder === 'desc' ? '↓' : ''}`.trim();
  btn.onclick = () => {
    state.sortOrder = (state.sortOrder === null || state.sortOrder === 'desc') ? 'asc' : 'desc';
    renderTransactionList();
    renderSortButton();
  };
}

// Spending Limit
function renderSpendingLimit() {
  const input = document.getElementById('spending-limit');
  if (state.spendingLimit !== null) input.value = state.spendingLimit;
  input.oninput = () => {
    const val = parseFloat(input.value);
    state.spendingLimit = (input.value === '' || isNaN(val) || val < 0) ? null : val;
    persistState();
    renderBalance();
  };
}

// Chart
let chartInstance = null;

function computeChartData(transactions) {
  const totals = Object.fromEntries(CATEGORIES.map(c => [c, 0]));
  transactions.forEach(t => { totals[t.category] = (totals[t.category] || 0) + t.amount; });
  const total = Object.values(totals).reduce((s, v) => s + v, 0);
  return { totals, total };
}

function renderChart() {
  const canvas = document.getElementById('expense-chart');
  const placeholder = document.getElementById('chart-placeholder');

  if (state.transactions.length === 0) {
    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
    canvas.style.display = 'none';
    placeholder.style.display = 'block';
    return;
  }

  placeholder.style.display = 'none';
  canvas.style.display = 'block';

  const { totals, total } = computeChartData(state.transactions);
  const chartLabels = CATEGORIES.map(c => {
    const pct = total > 0 ? ((totals[c] / total) * 100).toFixed(1) : '0.0';
    return `${c} (${pct}%)`;
  });

  try {
    if (chartInstance) chartInstance.destroy();
    chartInstance = new Chart(canvas, {
      type: 'pie',
      data: {
        labels: chartLabels,
        datasets: [{ data: CATEGORIES.map(c => totals[c]), backgroundColor: ['#FF6B6B', '#4ECDC4', '#FFD93D'] }],
      },
      options: { plugins: { legend: { position: 'bottom' } } },
    });
  } catch (err) {
    console.error('Chart.js failed:', err);
    placeholder.textContent = 'Chart unavailable.';
    placeholder.style.display = 'block';
    canvas.style.display = 'none';
  }
}

// Monthly Summary
function computeMonthlySummary(transactions) {
  const months = {};
  transactions.forEach(t => {
    const key = t.date.slice(0, 7);
    if (!months[key]) {
      months[key] = { total: 0, categories: Object.fromEntries(CATEGORIES.map(c => [c, 0])) };
    }
    months[key].total += t.amount;
    months[key].categories[t.category] = (months[key].categories[t.category] || 0) + t.amount;
  });
  return months;
}

function renderMonthlySummary() {
  const container = document.getElementById('monthly-summary');
  const summary = computeMonthlySummary(state.transactions);
  const keys = Object.keys(summary).sort().reverse();

  if (keys.length === 0) {
    container.innerHTML = '<p class="empty-state">No spending data available.</p>';
    return;
  }

  container.innerHTML = keys.map(month => {
    const { total, categories } = summary[month];
    const breakdown = CATEGORIES
      .filter(c => categories[c] > 0)
      .map(c => `<span class="cat-item">${c}: $${categories[c].toFixed(2)}</span>`)
      .join('');
    return `<div class="month-block">
      <h3>${month}</h3>
      <p class="month-total">Total: $${total.toFixed(2)}</p>
      <div class="month-breakdown">${breakdown}</div>
    </div>`;
  }).join('');
}

// View Toggle
function renderViewToggle() {
  const mainView = document.getElementById('main-view');
  const monthlyView = document.getElementById('monthly-view');
  const btnMain = document.getElementById('btn-main-view');
  const btnMonthly = document.getElementById('btn-monthly-view');

  function setView(view) {
    state.activeView = view;
    const isMain = view === 'main';
    mainView.hidden = !isMain;
    monthlyView.hidden = isMain;
    btnMain.classList.toggle('active', isMain);
    btnMonthly.classList.toggle('active', !isMain);
    if (!isMain) renderMonthlySummary();
  }

  btnMain.onclick = () => setView('main');
  btnMonthly.onclick = () => setView('monthly');
}

// Render All
function renderAll() {
  renderBalance();
  renderTransactionList();
  renderChart();
  if (state.activeView === 'monthly') renderMonthlySummary();
}

// Init
document.addEventListener('DOMContentLoaded', () => {
  loadState();
  renderForm();
  renderSortButton();
  renderSpendingLimit();
  renderViewToggle();
  renderAll();
});
