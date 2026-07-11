const WS_HOST = '192.168.0.36';
const WS_PORT = '8080';
const WS_URL = `wss://${WS_HOST}:${WS_PORT}`;

    let socket = null;
    let currentRole = null;
    let connectedDeviceName = null;
    let sensorStarted = false;
    let logFlushScheduled = false;

    const statusElement = document.getElementById('status');
    const roleInfoElement = document.getElementById('roleInfo');
    const messagesElement = document.getElementById('messages');
    const startSensorButton = document.getElementById('startSensorButton');
    const messageInput = document.getElementById('messageInput');
    const observerPanel = document.getElementById('observerPanel');
    const deviceListElement = document.getElementById('deviceList');
    const deviceNameInput = document.getElementById('deviceName');
    const sendButton = document.getElementById('sendButton');
    const messageCard = document.getElementById('messageCard');
    const testPanel = document.getElementById('testPanel');
    const thresholdInput = document.getElementById('thresholdInput');
    const digitsInput = document.getElementById('digitsInput');
    const displaySecondsInput = document.getElementById('displaySecondsInput');
    const cooldownMsInput = document.getElementById('cooldownMsInput');
    const feedbackTextInput = document.getElementById('feedbackTextInput');
    const testX = document.getElementById('testX');
    const testY = document.getElementById('testY');
    const testZ = document.getElementById('testZ');
    const testTimestamp = document.getElementById('testTimestamp');
    const viewportFlash = document.getElementById('viewportFlash');
    const feedbackOverlay = document.getElementById('feedbackOverlay');
    const feedbackText = document.getElementById('feedbackText');

    const knownDevices = new Map();
    const pendingMessages = [];
    const MAX_LOG_LINES = 300;
    const LOG_FLUSH_INTERVAL_MS = 80;
    let lastTestTriggerAt = 0;
    let feedbackHideTimer = null;

    function isSocketOpen() {
      return socket && socket.readyState === WebSocket.OPEN;
    }

    function formatTime(isoOrTimestamp) {
      if (!isoOrTimestamp) {
        return 'N/A';
      }

      const date = new Date(isoOrTimestamp);
      if (Number.isNaN(date.getTime())) {
        return String(isoOrTimestamp);
      }

      return date.toLocaleString();
    }

    function appendMessage(text) {
      pendingMessages.push(text);

      if (logFlushScheduled) {
        return;
      }

      logFlushScheduled = true;
      window.setTimeout(flushMessages, LOG_FLUSH_INTERVAL_MS);
    }

    function flushMessages() {
      const wasNearBottom = messagesElement.scrollHeight - messagesElement.scrollTop - messagesElement.clientHeight < 12;
      const fragment = document.createDocumentFragment();

      while (pendingMessages.length) {
        const paragraph = document.createElement('p');
        paragraph.textContent = pendingMessages.shift();
        fragment.appendChild(paragraph);
      }

      messagesElement.appendChild(fragment);

      while (messagesElement.childElementCount > MAX_LOG_LINES) {
        messagesElement.removeChild(messagesElement.firstElementChild);
      }

      if (wasNearBottom) {
        messagesElement.scrollTop = messagesElement.scrollHeight;
      }

      logFlushScheduled = false;

      if (pendingMessages.length) {
        logFlushScheduled = true;
        window.setTimeout(flushMessages, LOG_FLUSH_INTERVAL_MS);
      }
    }

    function updateRoleUI() {
      if (!currentRole) {
        roleInfoElement.textContent = 'Role: Not logged in';
        startSensorButton.disabled = true;
        observerPanel.style.display = 'none';
        testPanel.style.display = 'none';
        messageCard.style.display = 'block';
        messageInput.style.display = 'block';
        sendButton.style.display = 'inline-block';
        return;
      }

      roleInfoElement.innerHTML = `Role: ${currentRole} <span class="role-tag">${connectedDeviceName || 'unknown'}</span>`;
      const canStartSensor = currentRole === 'client' && isSocketOpen() && !sensorStarted;
      startSensorButton.disabled = !canStartSensor;
      observerPanel.style.display = currentRole === 'observer' ? 'block' : 'none';
      testPanel.style.display = currentRole === 'test' ? 'block' : 'none';
      messageCard.style.display = currentRole === 'test' ? 'none' : 'block';
      messageInput.style.display = currentRole === 'test' ? 'none' : 'block';
      sendButton.style.display = currentRole === 'test' ? 'none' : 'inline-block';
    }

    function connectAsTest() {
      deviceNameInput.value = 'Test';
      connect();
    }

    function getDigits() {
      const value = Number.parseInt(digitsInput.value, 10);
      if (Number.isNaN(value)) {
        return 2;
      }
      return Math.min(6, Math.max(0, value));
    }

    function formatSimpleTimestamp(timestamp) {
      const date = new Date(timestamp);
      if (Number.isNaN(date.getTime())) {
        return String(timestamp);
      }

      const pad2 = (value) => String(value).padStart(2, '0');
      const pad3 = (value) => String(value).padStart(3, '0');
      return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}.${pad3(date.getMilliseconds())}`;
    }

    function normalizeNumber(value, digits) {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return '-';
      }
      return value.toFixed(digits);
    }

    function hideFeedbackVisual() {
      feedbackOverlay.classList.remove('show');
      viewportFlash.classList.remove('active');
    }

    function triggerTestFeedback() {
      const now = Date.now();
      const cooldownMs = Math.max(0, Number(cooldownMsInput.value) || 0);
      if (now - lastTestTriggerAt < cooldownMs) {
        return;
      }

      lastTestTriggerAt = now;
      feedbackText.textContent = feedbackTextInput.value.trim() || 'TRIGGERED';
      feedbackOverlay.classList.add('show');
      viewportFlash.classList.add('active');

      if (feedbackHideTimer) {
        window.clearTimeout(feedbackHideTimer);
      }

      const displayMs = Math.max(100, Math.round((Number(displaySecondsInput.value) || 1.5) * 1000));
      feedbackHideTimer = window.setTimeout(() => {
        hideFeedbackVisual();
      }, displayMs);
    }

    function updateTestValuePanel(acceleration, timestamp) {
      if (currentRole !== 'test') {
        return;
      }

      const digits = getDigits();
      testX.textContent = normalizeNumber(acceleration.x, digits);
      testY.textContent = normalizeNumber(acceleration.y, digits);
      testZ.textContent = normalizeNumber(acceleration.z, digits);
      testTimestamp.textContent = formatSimpleTimestamp(timestamp);

      const threshold = Math.max(0, Number(thresholdInput.value) || 0);
      const exceedsThreshold = [acceleration.x, acceleration.y, acceleration.z]
        .some((value) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) > threshold);

      if (exceedsThreshold) {
        triggerTestFeedback();
      }
    }

    function renderDeviceList() {
      const devices = [...knownDevices.values()];
      deviceListElement.innerHTML = '';

      if (!devices.length) {
        const empty = document.createElement('li');
        empty.textContent = 'No active client device';
        deviceListElement.appendChild(empty);
        return;
      }

      for (const device of devices) {
        const item = document.createElement('li');
        const latest = device.lastAcceleration
          ? `x=${device.lastAcceleration.x}, y=${device.lastAcceleration.y}, z=${device.lastAcceleration.z}, ts=${formatTime(device.lastAcceleration.timestamp)}`
          : 'No acceleration data yet';

        item.textContent = `${device.deviceName} | connected: ${formatTime(device.connectedAt)} | latest: ${latest}`;
        deviceListElement.appendChild(item);
      }
    }

    function sendJson(payload) {
      if (!isSocketOpen()) {
        appendMessage('WebSocket is not connected.');
        return;
      }

      socket.send(JSON.stringify(payload));
    }

    function connect() {
      if (isSocketOpen()) {
        appendMessage('Already connected.');
        return;
      }

      socket = new WebSocket(WS_URL);
      const preferredName = deviceNameInput.value.trim();

      socket.onopen = () => {
        statusElement.textContent = 'Status: Connected to server';
        appendMessage('Connection: WebSocket connected');
        const loginPayload = {
          type: 'login',
          deviceName: preferredName || `anonymous-${Math.floor(Math.random() * 10000)}`
        };
        sendJson(loginPayload);
      };

      socket.onmessage = (event) => {
        handleServerMessage(event.data);
      };

      socket.onclose = () => {
        statusElement.textContent = 'Status: Disconnected from server';
        appendMessage('Connection: WebSocket disconnected');
        currentRole = null;
        connectedDeviceName = null;
        sensorStarted = false;
        knownDevices.clear();
        updateRoleUI();
        renderDeviceList();
      };

      socket.onerror = (event) => {
        statusElement.textContent = 'Status: WebSocket error';
        appendMessage(`WebSocket error: ${JSON.stringify({ type: event.type || 'unknown' })}`);
      };
    }

    function stopConnection() {
      if (!socket) {
        appendMessage('No active connection.');
        return;
      }

      if (sensorStarted) {
        window.removeEventListener('devicemotion', handleDeviceMotion);
      }

      sensorStarted = false;
      socket.close();
      socket = null;
      appendMessage('Connection closed manually.');
    }

    function requestDeviceList() {
      sendJson({ type: 'list_devices' });
    }

    function handleServerMessage(raw) {
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        return;
      }

      if (data.type === 'login_ack') {
        currentRole = data.role;
        connectedDeviceName = data.deviceName;
        statusElement.textContent = `Status: Logged in as ${data.role}`;
        appendMessage(`Connection: Logged in as ${data.role} (${data.deviceName})`);
        if (currentRole !== 'test') {
          hideFeedbackVisual();
        }
        updateRoleUI();
        if (currentRole === 'observer' || currentRole === 'test') {
          requestDeviceList();
        }
        return;
      }

      if (data.type === 'device_snapshot' && Array.isArray(data.devices)) {
        knownDevices.clear();
        for (const device of data.devices) {
          knownDevices.set(device.deviceName, device);
        }
        renderDeviceList();
        return;
      }

      if (data.type === 'device_joined' && data.device) {
        knownDevices.set(data.device.deviceName, data.device);
        renderDeviceList();
        return;
      }

      if (data.type === 'device_disconnected') {
        knownDevices.delete(data.deviceName);
        renderDeviceList();
        return;
      }

      if (data.type === 'acceleration_update') {
        const existing = knownDevices.get(data.deviceName) || {
          deviceName: data.deviceName,
          connectedAt: new Date().toISOString(),
        };
        existing.lastAcceleration = data.data;
        knownDevices.set(data.deviceName, existing);
        renderDeviceList();

        if (data.data) {
          updateTestValuePanel(data.data, data.data.timestamp || Date.now());
        }
      }
    }

    async function startAccelerationStream() {
      if (currentRole !== 'client') {
        statusElement.textContent = 'Status: Only Client can send acceleration data';
        return;
      }

      if (!isSocketOpen()) {
        statusElement.textContent = 'Status: Please connect first';
        return;
      }

      if (sensorStarted) {
        return;
      }

      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const permission = await DeviceMotionEvent.requestPermission();
        if (permission !== 'granted') {
          statusElement.textContent = 'Status: Motion permission denied';
          return;
        }
      }

      window.addEventListener('devicemotion', handleDeviceMotion, { passive: true });
      sensorStarted = true;
      statusElement.textContent = 'Status: Sending acceleration data';
      startSensorButton.disabled = true;
    }

    function handleDeviceMotion(event) {
      const acceleration = event.acceleration || event.accelerationIncludingGravity;

      if (!acceleration) {
        return;
      }

      const timestamp = Date.now();
      const payload = {
        type: 'acceleration',
        timestamp,
        x: acceleration.x,
        y: acceleration.y,
        z: acceleration.z
      };

      sendJson(payload);
    }

    function sendMessage() {
      const message = messageInput.value;

      if (!message) {
        return;
      }

      if (!isSocketOpen()) {
        appendMessage('WebSocket is not connected.');
        return;
      }

      socket.send(message);
      messageInput.value = '';
    }

    startSensorButton.addEventListener('click', () => {
      startAccelerationStream().catch((error) => {
        statusElement.textContent = `Status: ${error.message}`;
      });
    });

    updateRoleUI();
    renderDeviceList();


