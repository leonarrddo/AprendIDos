/**
 * AprendIDos - Controlador da Página do Certificado
 * Arquivo: certificado.js
 */

import {
  MANDATORY_LESSON_KEYS,
  MANDATORY_LESSON_TITLES,
  checkCertificateEligibility,
  resolveCertificateDate,
  formatCertificateDate,
  resolveStudentName,
  generateVerificationCode,
  getStoredCertificate,
  saveStoredCertificate
} from './certificado-logic.js';

let _currentUser = null;
let _currentCertData = null;
let _activeUtterance = null;
let _isSpeaking = false;

/* ===== CONTROLE DE ÁUDIO DO CERTIFICADO =====
 * updateAudioUI: atualiza o botão e label de "Ouvir Certificado" conforme estado de reprodução
 * stopAudio: cancela a síntese de voz ativa e reseta a UI
 * choosePreferredVoice: seleciona a melhor voz pt-BR disponível (Microsoft > Google > padrão)
 * speakText: inicia a leitura em voz alta do texto — um toque durante a fala interrompe
 ===== */
function updateAudioUI(isSpeaking, btnElement = null, labelElement = null) {
  _isSpeaking = isSpeaking;
  const btn = btnElement || document.getElementById('btnOuvirCert');
  const label = labelElement || document.getElementById('labelOuvirCert');
  if (btn) {
    if (isSpeaking) {
      btn.classList.add('speaking');
    } else {
      btn.classList.remove('speaking');
    }
  }
  if (label) {
    label.textContent = isSpeaking ? 'Toque para parar' : 'Ouvir Certificado';
  }
}

function stopAudio(btnElement = null, labelElement = null) {
  if (_isSpeaking && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch (e) {}
  }
  _activeUtterance = null;
  updateAudioUI(false, btnElement, labelElement);
}

function choosePreferredVoice(synthesis) {
  if (!synthesis || typeof synthesis.getVoices !== 'function') return null;
  const voices = synthesis.getVoices() || [];
  if (!voices.length) return null;

  const ptVoices = voices.filter(v => /^pt(-|_)?BR$/i.test(v.lang) || /^pt/i.test(v.lang));
  if (!ptVoices.length) return null;

  // Preferência por vozes brasileiras de alta qualidade: Microsoft ou Google
  return ptVoices.find(v => /Microsoft/i.test(v.name))
    || ptVoices.find(v => /Google/i.test(v.name))
    || ptVoices.find(v => /^pt(-|_)?BR$/i.test(v.lang))
    || ptVoices[0];
}

function speakText(text, btnElement = null, labelElement = null) {
  if (!text) return;

  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance !== 'function') {
    const status = document.getElementById('certAudioStatus');
    if (status) status.textContent = 'Síntese de voz não disponível neste dispositivo.';
    return;
  }

  const synthesis = window.speechSynthesis;

  // Se já houver leitura ativa, o toque interrompe (comportamento de alternância)
  if (_isSpeaking || synthesis.speaking) {
    stopAudio(btnElement, labelElement);
    return;
  }

  const status = document.getElementById('certAudioStatus');
  if (status) status.textContent = '';

  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'pt-BR';

  const voice = choosePreferredVoice(synthesis);
  if (voice) {
    utter.voice = voice;
  }

  // Manter referência ativa no escopo do módulo previne a coleta de lixo (GC)
  // precoce do Chromium/Windows antes ou durante a reprodução da fala.
  _activeUtterance = utter;

  utter.onstart = () => {
    updateAudioUI(true, btnElement, labelElement);
  };

  utter.onend = () => {
    if (_activeUtterance === utter) {
      _activeUtterance = null;
      updateAudioUI(false, btnElement, labelElement);
    }
  };

  utter.onerror = (err) => {
    console.warn('Erro na síntese nativa:', err);
    if (_activeUtterance === utter) {
      _activeUtterance = null;
      updateAudioUI(false, btnElement, labelElement);
    }
  };

  // Se o sintetizador estiver suspenso por inatividade no Chromium, desengasga
  if (synthesis.paused) {
    try { synthesis.resume(); } catch (e) {}
  }

  updateAudioUI(true, btnElement, labelElement);
  synthesis.speak(utter);
}

/* ===== CARREGAMENTO E RENDERIZAÇÃO DO CERTIFICADO =====
 * loadCertificate: busca usuário e progresso, verifica elegibilidade e
 *   renderiza a seção correta (certificado emitido ou lista de pendências)
 * renderEligibleCertificate: preenche nome, data, código de autenticidade
 *   e badge de sincronização; persiste os dados no localStorage
 * renderIncompleteCertificate: exibe contador de lições e lista cada atividade
 *   como "concluída" (ícone verde) ou "pendente" (ícone cinza)
 ===== */
async function loadCertificate() {
  const loadingEl = document.getElementById('certLoading');
  const eligibleEl = document.getElementById('certEligibleSection');
  const incompleteEl = document.getElementById('certIncompleteSection');

  try {
    // 1. Obtém usuário atual
    if (window.AprendIDosAuth?.getCurrentUser) {
      try { _currentUser = await window.AprendIDosAuth.getCurrentUser(); } catch(e) {}
    }
    if (!_currentUser) {
      try {
        const raw = localStorage.getItem('aprendidos_usuario');
        if (raw) _currentUser = JSON.parse(raw);
      } catch (e) {}
    }

    // 2. Obtém progresso das lições
    let progResult = { progress: {}, localOnlyCount: 0 };
    if (window.AprendIDosAuth?.getLessonProgress) {
      try { progResult = await window.AprendIDosAuth.getLessonProgress(); } catch(e) {}
    } else {
      const storageKey = _currentUser?.id
        ? (_currentUser.isDemo ? `aprendidos_progresso_demo_${_currentUser.id}` : `aprendidos_progresso_${_currentUser.id}`)
        : 'aprendidos_progresso_anonymous_v2';
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) progResult.progress = JSON.parse(raw);
      } catch(e) {}
    }

    const progress = progResult?.progress || {};
    const status = checkCertificateEligibility(progress, MANDATORY_LESSON_KEYS);

    if (loadingEl) loadingEl.style.display = 'none';

    if (status.eligible) {
      renderEligibleCertificate(progress, progResult.localOnlyCount);
      if (eligibleEl) eligibleEl.style.display = 'block';
      if (incompleteEl) incompleteEl.style.display = 'none';
    } else {
      renderIncompleteCertificate(status, progress);
      if (eligibleEl) eligibleEl.style.display = 'none';
      if (incompleteEl) incompleteEl.style.display = 'flex';
    }
  } catch (error) {
    console.error('Erro ao processar certificado:', error);
    if (loadingEl) loadingEl.style.display = 'none';
    if (incompleteEl) {
      incompleteEl.style.display = 'flex';
      const title = incompleteEl.querySelector('.incomplete-title');
      if (title) title.textContent = 'Não foi possível carregar o progresso no momento.';
    }
  }
}

function renderEligibleCertificate(progress, localOnlyCount = 0) {
  const stored = getStoredCertificate(localStorage, _currentUser);
  const studentName = resolveStudentName(_currentUser, stored);
  const issuedAt = resolveCertificateDate(progress, stored);
  const formattedDate = formatCertificateDate(issuedAt);
  const authCode = generateVerificationCode(_currentUser?.id, issuedAt);

  _currentCertData = {
    issuedAt,
    customName: stored?.customName || '',
    verificationCode: authCode
  };

  saveStoredCertificate(localStorage, _currentUser, _currentCertData);

  const nameEl = document.getElementById('certStudentName');
  const dateEl = document.getElementById('certDateDisplay');
  const codeEl = document.getElementById('certAuthCode');
  const syncBadge = document.getElementById('syncStatusBadge');

  if (nameEl) nameEl.textContent = studentName;
  if (dateEl) dateEl.textContent = formattedDate;
  if (codeEl) codeEl.textContent = `ID de Autenticidade: ${authCode}`;

  if (syncBadge) {
    if (localOnlyCount > 0) {
      syncBadge.className = 'sync-status-badge local_only';
      syncBadge.innerHTML = '<i class="fas fa-mobile-alt" aria-hidden="true"></i> Salvo neste aparelho (sincronização pendente)';
    } else {
      syncBadge.className = 'sync-status-badge';
      syncBadge.innerHTML = '<i class="fas fa-check-circle" aria-hidden="true"></i> Conquista Registrada na Nuvem';
    }
  }
}

function renderIncompleteCertificate(status, progress) {
  const countEl = document.getElementById('incompleteCountDisplay');
  if (countEl) countEl.textContent = `${status.completedCount} de ${status.total}`;

  const listEl = document.getElementById('incompleteLessonsList');
  if (listEl) {
    listEl.innerHTML = '';
    MANDATORY_LESSON_KEYS.forEach(key => {
      const isDone = progress[key]?.completed;
      const title = MANDATORY_LESSON_TITLES[key] || key;
      const li = document.createElement('li');
      li.className = isDone ? 'done' : 'pending';
      li.innerHTML = isDone
        ? `<i class="fas fa-check-circle" aria-hidden="true"></i> ${title}`
        : `<i class="far fa-circle" aria-hidden="true"></i> ${title} (pendente)`;
      listEl.appendChild(li);
    });
  }
}

/* ===== AÇÕES DO USUÁRIO =====
 * ouvirCertificado: lê o texto completo do certificado em voz alta via síntese
 * ouvirMensagemIncompleta: narra a mensagem de encorajamento com o progresso atual
 * abrirModalNome / fecharModalNome: exibe/oculta o modal de edição do nome impresso
 * salvarNomeCustom: salva o nome personalizado no localStorage e atualiza a exibição
 ===== */
window.ouvirCertificado = function(btn) {
  const name = document.getElementById('certStudentName')?.textContent || 'Aprendiz';
  const date = document.getElementById('certDateDisplay')?.textContent || '';
  const label = document.getElementById('labelOuvirCert');

  const texto = `Certificado de conclusão do AprendIDos. Certificamos com reconhecimento e alegria que ${name} concluiu todas as 9 atividades da jornada de alfabetização da plataforma AprendIDos em ${date}. Parabéns pelo seu esforço, dedicação e vitória!`;
  speakText(texto, btn, label);
};

window.ouvirMensagemIncompleta = function() {
  const count = document.getElementById('incompleteCountDisplay')?.textContent || '';
  const texto = `Para emitir o seu certificado, é necessário concluir as 9 atividades do AprendIDos. Você já concluiu ${count} atividades. Continue praticando no seu próprio ritmo, falta pouco para sua conquista!`;
  speakText(texto);
};

window.abrirModalNome = function() {
  const backdrop = document.getElementById('modalNomeBackdrop');
  const input = document.getElementById('inputNomeCustom');
  const current = document.getElementById('certStudentName')?.textContent || '';
  if (input) input.value = current !== 'Aprendiz' ? current : '';
  if (backdrop) backdrop.classList.add('visible');
  if (input) input.focus();
};

window.fecharModalNome = function() {
  const backdrop = document.getElementById('modalNomeBackdrop');
  if (backdrop) backdrop.classList.remove('visible');
};

window.salvarNomeCustom = function() {
  const input = document.getElementById('inputNomeCustom');
  const raw = input ? input.value.trim() : '';
  const newName = raw.length > 0 ? raw : (_currentUser?.name || 'Aprendiz');

  if (!_currentCertData) _currentCertData = {};
  _currentCertData.customName = raw;
  saveStoredCertificate(localStorage, _currentUser, _currentCertData);

  const nameEl = document.getElementById('certStudentName');
  if (nameEl) nameEl.textContent = newName;

  window.fecharModalNome();
};

// Fecha modal com a tecla ESC
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    window.fecharModalNome();
  }
});

// Inicializa ao carregar a página
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', loadCertificate);
} else {
  loadCertificate();
}

