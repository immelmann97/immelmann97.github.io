let ws;
let isPrinterOnline = false;
let isPrinting = false;
let SDfileList = [];
let isFileList = false;
let logMessages = [];       // Array to store log messages
let rawDataBuffer = '';     // Accumulates incoming data
let lineQueue = [];         // Stores complete lines for processing
let movementStep = 10; 
let printingStatusIntervalID;   // Default movement step in mm
let isTempChartLoaded = false; // Flag to check if the temperature chart is loaded 
let temperatureChart; // Chart.js instance
let bedLevelingDataInitialized = false; // Flag to check if bed leveling data is initialized
let bedLevelingNumerData = 0;
let bedLevelingData = {X: [], Y: [], Z: []}; // Data for bed leveling
let autoScrollEnabled = false;
let printStartTime = null; // Store the time when the print starts
let printInterval = null; // Interval to update elapsed and estimated time
let numberActionNotificationFile = 0; // Counter for action notification files
let temperatureMonitoringIntervalID = null; // Store the interval ID for temperature monitoring
const springsCorners = [
    { x: 20,   y: 20   },   // Front-left
    { x: 270, y: 20   },   // Front-right
    { x: 270, y: 270 },   // Back-right
    { x: 20,   y: 270 }    // Back-left
];
let springsProbeResults = [];
let springsProbeStep = 0;
let springsProbeRepeat = 1;
let springsProbeActive = false;
let probeNextCornerTimerID;

// Variables to store printer's head position and temperatures
let headPosition = { X: 0.00, Y: 0.00, Z: 0.00 }; // Store the head position
let temperatures = { headTemp: 0, targetHeadTemp: 0, bedTemp: 0, targetBedTemp: 0 }; // Bed and head temperatures

// Buffers to store the last 15 values
const bufferSize = 15;
const bedTempBuffer = [];
const bedTargetBuffer = [];
const headTempBuffer = [];
const headTargetBuffer = [];
const timeLabels = [];

// Progress history
const progressHistory = []; // Array to store the last 50 progress increments
const maxProgressHistorySize = 50; // Maximum size of the history

// Initialize the Chart.js graph
document.addEventListener('DOMContentLoaded', () => {
    const ctx = document.getElementById('temperatureGraph').getContext('2d');
    temperatureChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: timeLabels, // Time labels
            datasets: [
                {
                    label: 'Bed Temp (Actual)',
                    data: bedTempBuffer,
                    borderColor: '#27ae60', // Green
                    backgroundColor: 'rgba(39, 174, 96, 0.2)',
                    fill: true,
                    tension: 0.3,
                },
                {
                    label: 'Bed Temp (Target)',
                    data: bedTargetBuffer,
                    borderColor: '#f39c12', // Orange
                    backgroundColor: 'rgba(243, 156, 18, 0.2)',
                    fill: true,
                    tension: 0.3,
                },
                {
                    label: 'Head Temp (Actual)',
                    data: headTempBuffer,
                    borderColor: '#3498db', // Blue
                    backgroundColor: 'rgba(52, 152, 219, 0.2)',
                    fill: true,
                    tension: 0.3,
                },
                {
                    label: 'Head Temp (Target)',
                    data: headTargetBuffer,
                    borderColor: '#9b59b6', // Purple
                    backgroundColor: 'rgba(155, 89, 182, 0.2)',
                    fill: true,
                    tension: 0.3,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: {
                    title: {
                        display: true,
                        text: 'Time',
                        color: '#ffffff',
                    },
                    ticks: {
                        color: '#ffffff',
                    },
                },
                y: {
                    title: {
                        display: true,
                        text: 'Temperature (°C)',
                        color: '#ffffff',
                    },
                    ticks: {
                        color: '#ffffff',
                    },
                },
            },
            plugins: {
                legend: {
                    labels: {
                        color: '#ffffff', // Legend text color
                    },
                },
            },
        },
    });
});

function updatePrinterStatus() {
    const statusElement = document.getElementById("printerStatus");

    if (isPrinterOnline) {
        statusElement.textContent = "Online";
        statusElement.classList.add("online");
    } else {
        statusElement.textContent = "Offline";
        statusElement.classList.remove("online");
    }
}

// Example: Update the status when the WebSocket connection changes
function connectWebSocket() {
    ws = new WebSocket("ws://192.168.1.101/ws");
    ws.onopen = () => {
        log("Connected to WebSocket");
        isPrinterOnline = true;
        updatePrinterStatus(); // Update status to online
        sendGCode("M114"); // Request head position
        sendGCode("M105"); // Request temperatures
    };
    ws.onmessage = (event) => handleWebSocketMessage(event.data);
    ws.onclose = () => {
        isPrinterOnline = false;
        updatePrinterStatus(); // Update status to offline
        log("Disconnected from WebSocket");
    };
    ws.onerror = (error) => log("WebSocket Error: " + error.message);
}

function sendMessage() {
    const input = document.getElementById("messageInput");
    const message = input.value.trim();
    if (message) {
        ws.send(message);
        log("Sent: " + message);
        input.value = "";
    }
}

function reconnectWebSocket() {
    if (ws) {
        ws.close();
    }
    connectWebSocket();
}

function log(message) {
    // Filter out messages that are exactly "wait" (case-insensitive)
    if (message.trim().toLowerCase() === "wait") {
        return; // Skip logging this message
    }

    const entry = document.createElement("div");
    entry.textContent = message;

    // Store the message in memory
    logMessages.push(message);

    const logDiv = document.getElementById("log");

    // Check if the active section is "console" before appending to logDiv
    const activeSection = document.querySelector('.section.active');
    if (activeSection && activeSection.id === "console") {
        logDiv.appendChild(entry); // Adds the new message to the bottom
    } else {
        // console.log("LogDiv is not available or the active section is not 'console'. Message:", message);
    }

    if (autoScrollEnabled) {
        scrollToEnd();
    }
}

// Function to display stored logs when logDiv becomes available
function displayStoredLogs(logDiv) {
    logMessages.forEach((msg) => {
        const entry = document.createElement("div"); // Create a new div for each message
        entry.textContent = msg; // Set the message text
        logDiv.appendChild(entry); // Append the div to the logDiv
    });
    logMessages = []; // Clear stored logs after displaying
}

function toggleAutoScroll() {
    autoScrollEnabled = !autoScrollEnabled;

    // Update the button's appearance
    const autoScrollButton = document.querySelector(".button-container button:nth-child(2)"); // Select the "Toggle Auto Scroll" button
    if (autoScrollEnabled) {
        autoScrollButton.classList.add("active");
    } else {
        autoScrollButton.classList.remove("active");
    }

    // console.log("Auto Scroll:", autoScrollEnabled ? "Enabled" : "Disabled");
}

function scrollToEnd() {
    const logDiv = document.getElementById("log");
    logDiv.scrollTop = logDiv.scrollHeight; // Scroll to the bottom
}

function toggleNavbar() {
    var x = document.getElementById("myNavbar");
    if (x.className === "navbar") {
        x.className += " responsive";
    } else {
        x.className = "navbar";
    }
}

function showSection(sectionId) {
    var sections = document.getElementsByClassName("section");
    for (var i = 0; i < sections.length; i++) {
        sections[i].classList.remove("active");
    }
    document.getElementById(sectionId).classList.add("active");

    savePageState();

    if (sectionId === "sd-content") {
        sendGCode("M20");
    }

    if (sectionId === "console") {
        const logDiv = document.getElementById("log");
        displayStoredLogs(logDiv); // Display stored logs when switching to the console page
    }

    if (sectionId === "bed_leveling") {
        displayBedLevelingData(); // Display the bed leveling data
    }
}

function sendGCode(gcode) {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(gcode);
        log("Sent G-code: " + gcode);
    } else {
        log("WebSocket is not open");
    }

    if (gcode === "M524") {
        stopPrintState();
    }

    if (gcode === "M25") {
        pausePrintState();
    }
}

function stopPrintState() {
    clearInterval(printingStatusIntervalID); // Stop updating print status
    sendGCode("M155 S0"); // Disable temperature reporting
    sendGCode("M154 S0"); // Disable temperature reporting
    stopPrintTimer(); // Stop the print timer
    const printStatusDiv = document.getElementById("printing");
    printStatusDiv.classList.remove("active"); // Hide the print status div
    isPrinting = false;
}

function updateHeadPosition(x, y, z) {
    headPosition.X = x;
    headPosition.Y = y;
    headPosition.Z = z;

    // Update the HTML elements
    document.getElementById("headX").textContent = x.toFixed(2);
    document.getElementById("headY").textContent = y.toFixed(2);
    document.getElementById("headZ").textContent = z.toFixed(2);
}

function handleWebSocketMessage(message) {
    // console.log(message);

    // Example: Parse the message for head position (e.g., "X:10.00 Y:20.00 Z:5.00")
    if (message.includes("X:") && message.includes("Y:") && message.includes("Z:")) {
        const match = message.match(/X:([\d.-]+)\s+Y:([\d.-]+)\s+Z:([\d.-]+)/);
        if (match) {
            const x = parseFloat(match[1]);
            const y = parseFloat(match[2]);
            const z = parseFloat(match[3]);
            updateHeadPosition(x, y, z); // Update the head position
        }
    }

    // Append the new chunk of data to the buffer.
    rawDataBuffer += message;

    // Split the buffer into lines.
    // This will produce an array where each element (except possibly the last)
    // is a complete line ending with "\n".
    const parts = rawDataBuffer.split('\n');

    // The last element may be an incomplete line. Save it back to rawDataBuffer.
    rawDataBuffer = parts.pop();

    // Add complete lines to the processing queue.
    lineQueue.push(...parts);

    // Process the complete lines.
    processLineQueue()

}

function processLineQueue() {
    console.log("Processing line queue:", lineQueue);
    lineQueue.forEach((line) => {
        // log(line);
        if (line.includes("wait")) {
            // Skip this line
            return;
        }

        const cleanedLine = line.replace(/[`]/g, '').replace(/[^\x20-\x7E]/g, '')
        log(cleanedLine);

        // Handle M114 response (head position)
        if (cleanedLine.includes("X:")) {
            // Extract only the part before "Count" (or "E:" if you prefer)
            let mainPart = cleanedLine;
            if (mainPart.includes("Count")) {
                mainPart = mainPart.split("Count")[0];
            }
            // Now match only the first X, Y, Z
            const positionMatch = mainPart.match(/X:([\d.-]+)\s+Y:([\d.-]+)\s+Z:([\d.-]+)/);
            if (positionMatch) {
                headPosition.X = parseFloat(positionMatch[1]);
                headPosition.Y = parseFloat(positionMatch[2]);
                headPosition.Z = parseFloat(positionMatch[3]);
                log(`Head Position - X: ${headPosition.X}, Y: ${headPosition.Y}, Z: ${headPosition.Z}`);
            }
        }

        // Handle M105 response (temperatures)
        if (cleanedLine.includes("T:")) {
            const tempMatch = cleanedLine.match(/T:([\d.]+)\s+\/([\d.]+)\s+B:([\d.]+)\s+\/([\d.]+)/);
            if (tempMatch) {
                temperatures.headTemp = parseFloat(tempMatch[1]);
                temperatures.targetHeadTemp = parseFloat(tempMatch[2]);
                temperatures.bedTemp = parseFloat(tempMatch[3]);
                temperatures.targetBedTemp = parseFloat(tempMatch[4]);
                log(`Temperatures - Head: ${temperatures.headTemp}°C (Target: ${temperatures.targetHeadTemp}°C), Bed: ${temperatures.bedTemp}°C (Target: ${temperatures.targetBedTemp}°C)`);

                // Update the buffers
                updateTemperatureBuffers();

                // Update the temperature display
                updateTemperatureDisplay();
            }
        }

        // Handle SD file list responses
        if (cleanedLine.includes("Begin file list")) {
            isFileList = true;
        }

        if (isFileList && (cleanedLine.includes('.GCO ') || cleanedLine.includes('.GCODE ') || cleanedLine.includes('.G '))) {
            // console.log("Found GCO file:", cleanedLine);
            SDfileList.push(cleanedLine);
        }

        if (cleanedLine.includes("End file list")) {
            isFileList = false;
            // console.log("SD file list:", SDfileList);
            updateFileList(SDfileList);
            SDfileList = [];
        }

        if (cleanedLine.includes("SD printing byte")) {
            const match = cleanedLine.match(/SD printing byte (\d+)\/(\d+)/);
            if (match) {
                const currentBytes = parseInt(match[1], 10);
                const totalBytes = parseInt(match[2], 10);
                const progress = (currentBytes / totalBytes) * 100;
    
                const progressBar = document.getElementById("progress-bar");
                const progressPercentage = document.getElementById("progress-percentage");
    
                progressBar.style.width = `${progress.toFixed(2)}%`;
                progressPercentage.textContent = `${progress.toFixed(2)}%`;
    
                // Add the progress and timestamp to the history
                const now = Date.now();
                progressHistory.push({ progress, timestamp: now });
    
                // Limit the history size to the last 50 increments
                if (progressHistory.length > maxProgressHistorySize) {
                    progressHistory.shift();
                }
            }
        }

        if (cleanedLine.includes("G29 W")) {
            const parts = cleanedLine.split(" ");

            if (bedLevelingNumerData == 0) {
                // Initialize bedLevelingData if it's not already initialized
                bedLevelingData = { X: [], Y: [], Z: [] };
                bedLevelingDataInitialized = false; // Reset the initialization flag
            }

            parts.forEach((part) => {
                if (part.startsWith("I")) {
                    const iValue = parseFloat(part.substring(1));
                    bedLevelingData.X.push(iValue);
                }

                if (part.startsWith("J")) {
                    const jValue = parseFloat(part.substring(1));
                    bedLevelingData.Y.push(jValue);
                }

                if (part.startsWith("Z")) {
                    const zValue = parseFloat(part.substring(1));
                    bedLevelingData.Z.push(zValue);
                }
                
            })

            console.log("Bed Leveling Data:", bedLevelingData);

            if (++bedLevelingNumerData >= 25) {
                bedLevelingNumerData = 0; // Reset the counter
                bedLevelingDataInitialized = true;
            }
        }

        if (cleanedLine.includes("Done printing file")) {
            pausePrintState();
        }

        if (cleanedLine.startsWith("//action:notification")) {
            if (cleanedLine.includes(".gcode")) {
                numberActionNotificationFile++;
                // console.log(numberActionNotificationFile);
                if (numberActionNotificationFile === 3) {
                    // startPrintTimer(); // Start the print timer
                    numberActionNotificationFile = 0;
                }
            }
        }

        if (cleanedLine.includes("M851")) {
            // Extract Z offset value (with sign), even if X and Y are present
            const zOffsetMatch = cleanedLine.match(/M851.*Z([-+]?\d*\.?\d+)/);
            if (zOffsetMatch) {
                const zOffset = parseFloat(zOffsetMatch[1]);
                console.log(`Z Offset: ${zOffset}`);
                // Fill the input field
                const zOffsetInput = document.getElementById("zOffsetInput");
                if (zOffsetInput) {
                    zOffsetInput.value = zOffset.toFixed(3);
                }
                // Also show it as text
                document.getElementById("zOffsetValue").textContent = `Z Offset: ${zOffset.toFixed(3)} mm`;
            }
        }

        if (/^Bed X:[\d.+-]+\s+Y:[\d.+-]+\s+Z:([-+]?\d*\.?\d+)/.test(cleanedLine)) {
            console.log("Found Bed Z value in line:", cleanedLine);
            const match = cleanedLine.match(/^Bed X:[\d.+-]+\s+Y:[\d.+-]+\s+Z:([-+]?\d*\.?\d+)/);
            if (match) {
                const zValue = parseFloat(match[1]);
                handleSpringsProbeResponse(zValue);
            }
        }
    });
    // console.log("Clear the line queue after processing");
    // Clear the queue after processing
    lineQueue = [];
}

function updateFileList(fileList) {
    var fileListElement = document.getElementById('fileList');
    fileListElement.innerHTML = '';

    fileList.forEach(function(file) {
        // Split the file string into name and size
        const [fileName, fileSizeRaw] = file.split(' ');

        // Filter out non-numeric characters from the file size
        const fileSize = parseInt(fileSizeRaw.replace(/\D/g, ''), 10);

        // Format the file size
        const formattedSize = formatFileSize(fileSize);

        // Create a container for the file entry
        const fileContainer = document.createElement('div');
        fileContainer.className = 'file-entry';

        // Create an element for the file name
        const nameElement = document.createElement('span');
        nameElement.className = 'file-name';
        nameElement.textContent = fileName;

        // Create an element for the file size
        const sizeElement = document.createElement('span');
        sizeElement.className = 'file-size';
        sizeElement.textContent = formattedSize;

        // Create a button for printing
        const printButton = document.createElement('button');
        printButton.className = 'print-button';
        printButton.innerHTML = '&#128424;'; // Printer icon
        printButton.onclick = function () {
            resumePrintState();
            sendGCode(`M23 ${fileName}`);
            sendGCode('M24');

        };

        // Append elements to the container
        fileContainer.appendChild(nameElement);
        fileContainer.appendChild(sizeElement);
        fileContainer.appendChild(printButton);

        // Append the container to the file list
        fileListElement.appendChild(fileContainer);
    });
}



function sendTemperatureCommand() {
    sendGCode("M105");
}

// Helper function to format file size
function formatFileSize(size) {
    if (size >= 1e9) {
        return (size / 1e9).toFixed(2) + ' GB';
    } else if (size >= 1e6) {
        return (size / 1e6).toFixed(2) + ' MB';
    } else if (size >= 1e3) {
        return (size / 1e3).toFixed(2) + ' KB';
    } else {
        return size + ' bytes';
    }
}

function moveHead(axis, delta) {
    if (axis === 'X') {
        headPosition.X += delta; // Update the X position
        sendGCode(`G0 X${headPosition.X.toFixed(2)} Y${headPosition.Y.toFixed(2)} Z${headPosition.Z.toFixed(2)}`);
    } else if (axis === 'Y') {
        headPosition.Y += delta; // Update the Y position
        sendGCode(`G0 X${headPosition.X.toFixed(2)} Y${headPosition.Y.toFixed(2)} Z${headPosition.Z.toFixed(2)}`);
    } else if (axis === 'Z') {
        headPosition.Z += delta; // Update the Z position
        sendGCode(`G0 X${headPosition.X.toFixed(2)} Y${headPosition.Y.toFixed(2)} Z${headPosition.Z.toFixed(2)}`);
    }
}

function setHeadMovementRange(value) {
    // Update the global movementStep variable
    movementStep = value;

    // Get all buttons in the move-options container
    const buttons = document.querySelectorAll('.move-options button');

    // Remove the 'active' class from all buttons
    buttons.forEach((button) => button.classList.remove('active'));

    // Add the 'active' class to the clicked button
    const clickedButton = Array.from(buttons).find(
        (button) => parseFloat(button.textContent) === value
    );
    if (clickedButton) {
        clickedButton.classList.add('active');
    }
}

function updateTemperatureDisplay() {
    // Update bed temperature
    const bedTempElement = document.getElementById("bedTemp");
    const bedTargetElement = document.getElementById("bedTarget");
    bedTempElement.textContent = `${temperatures.bedTemp.toFixed(1)}°C`;
    bedTargetElement.textContent = `Target: ${temperatures.targetBedTemp.toFixed(1)}°C`;

    // Update nozzle temperature
    const nozzleTempElement = document.getElementById("nozzleTemp");
    const nozzleTargetElement = document.getElementById("nozzleTarget");
    nozzleTempElement.textContent = `${temperatures.headTemp.toFixed(1)}°C`;
    nozzleTargetElement.textContent = `Target: ${temperatures.targetHeadTemp.toFixed(1)}°C`;

    savePageState();
}

function updatePrintStatus() {
    const printStatusDiv = document.getElementById("print-status");

    if (isPrinting) {
        // Show the print status div as active
        printStatusDiv.classList.add("active");
    } else {
        // Fade the print status div
        printStatusDiv.classList.remove("active");
    }

    // Send the M27 command to get print progress if printing
    if (isPrinting) {
        sendGCode("M27");
    }
}

function resumePrintState() {
    if (isPrinting) {
        return;
    }

    isPrinting = true;
    printingStatusIntervalID = setInterval(updatePrintStatus, 2500);
    sendGCode("M155 S5"); // Enable temperature reporting every 5 seconds
    sendGCode("M154 S3"); // Enable temperature reporting every 3 seconds
    startPrintTimer(); // Start the print timer
    const printStatusDiv = document.getElementById("printing");
    printStatusDiv.classList.add("active");

}

function getHeadPosition() {
    sendGCode("M114"); // Request head position
}

function pausePrintState() {
    if (!isPrinting) {
        return;
    }
    isPrinting = false;
    clearInterval(printingStatusIntervalID); // Stop updating print status
    sendGCode("M155 S0"); // Disable temperature reporting
    sendGCode("M154 S0"); // Disable temperature reporting
    stopPrintTimer(); // Stop the print timer
    const printStatusDiv = document.getElementById("printing");
    printStatusDiv.classList.remove("active"); // Hide the print status div
}

function updateTemperatureBuffers() {
    const now = new Date().toLocaleTimeString(); // Current time as label

    // Remove the oldest data if the buffer size exceeds the limit
    if (timeLabels.length >= bufferSize) {
        timeLabels.shift();
        bedTempBuffer.shift();
        bedTargetBuffer.shift();
        headTempBuffer.shift();
        headTargetBuffer.shift();
    }

    // Add the latest data to the buffers
    timeLabels.push(now);
    bedTempBuffer.push(temperatures.bedTemp);
    bedTargetBuffer.push(temperatures.targetBedTemp);
    headTempBuffer.push(temperatures.headTemp);
    headTargetBuffer.push(temperatures.targetHeadTemp);

    // Update the graph only if the chart is initialized
    if (temperatureChart) {
        temperatureChart.update();
    } else {
        console.warn("Temperature chart is not initialized yet.");
    }
    
}

function handleKeyPress(event) {
    if (event.key === "Enter") {
        sendMessage(); // Call the sendMessage function
    }
}

function displayBedLevelingData() {
    const matrixContainer = document.getElementById("bedLevelingMatrix");

    // Clear existing content
    matrixContainer.innerHTML = "";

    if (!bedLevelingDataInitialized) {
        matrixContainer.textContent = "Bed leveling data is not initialized.";
        return;
    }

    // console.log("Bed Leveling Data:", bedLevelingData);

    // Calculate the number of rows and columns
    const totalElements = bedLevelingData.Z.length;
    const rows = Math.sqrt(totalElements);
    const cols = rows;

    if (!Number.isInteger(rows)) {
        matrixContainer.textContent = "Invalid bed leveling data.";
        return;
    }

    // Find the minimum and maximum Z values
    const minZ = Math.min(...bedLevelingData.Z);
    const maxZ = Math.max(...bedLevelingData.Z);

    // console.log(`Min Z: ${minZ}, Max Z: ${maxZ}`);

    // Set the grid layout
    matrixContainer.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
    matrixContainer.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;

    // Helper function to map Z values to a color
    function getColorForZ(zValue) {
        const ratio = (zValue - minZ) / (maxZ - minZ); // Normalize Z value to a range of 0 to 1
        const red = Math.round(255 * ratio); // Red increases with the ratio
        const blue = Math.round(255 * (1 - ratio)); // Blue decreases with the ratio
        return `rgb(${red}, 0, ${blue})`; // Return the color as an RGB string
    }

    // Generate the matrix
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
            const index = i * cols + j; // Calculate the index in the flat arrays
            const zValue = bedLevelingData.Z[index];

            const cellDiv = document.createElement("div");
            cellDiv.classList.add("cell");

            // Set the background color based on the Z value
            cellDiv.style.backgroundColor = getColorForZ(zValue);

            // Display the Z value in the cell
            cellDiv.textContent = zValue.toFixed(2);

            // Append the cell to the matrix container
            matrixContainer.appendChild(cellDiv);
        }
    }
}

function startPrintTimer() {
    printStartTime = Date.now(); // Record the start time
    if (printInterval) clearInterval(printInterval); // Clear any existing interval

    // Update elapsed and estimated time every second
    printInterval = setInterval(updatePrintTimes, 1000);
}

function stopPrintTimer() {
    if (printInterval) {
        clearInterval(printInterval);
        printInterval = null;
    }
}

function updatePrintTimes() {
    const elapsedTimeElement = document.getElementById("elapsed-time");
    const estimatedTimeElement = document.getElementById("estimated-time");
    const progressPercentageElement = document.getElementById("progress-percentage");

    // Calculate elapsed time
    const now = Date.now();
    const elapsedTime = Math.floor((now - printStartTime) / 1000); // Elapsed time in seconds
    const elapsedHours = Math.floor(elapsedTime / 3600);
    const elapsedMinutes = Math.floor((elapsedTime % 3600) / 60);
    const elapsedSeconds = elapsedTime % 60;

    elapsedTimeElement.textContent = `Elapsed Time: ${formatTime(elapsedHours)}:${formatTime(elapsedMinutes)}:${formatTime(elapsedSeconds)}`;

    // Calculate estimated time remaining using progress history
    const progressPercentage = parseFloat(progressPercentageElement.textContent.replace("%", "")) || 0;
    if (progressPercentage > 0 && progressHistory.length > 1) {
        // Calculate the average speed of progress (percentage per second)
        let totalProgressDelta = 0;
        let totalTimeDelta = 0;

        for (let i = 1; i < progressHistory.length; i++) {
            const progressDelta = progressHistory[i].progress - progressHistory[i - 1].progress;
            const timeDelta = (progressHistory[i].timestamp - progressHistory[i - 1].timestamp) / 1000; // Convert to seconds

            totalProgressDelta += progressDelta;
            totalTimeDelta += timeDelta;
        }

        const averageSpeed = totalProgressDelta / totalTimeDelta; // Percentage per second

        // Calculate the remaining time
        const remainingPercentage = 100 - progressPercentage;
        const remainingTime = Math.floor(remainingPercentage / averageSpeed); // Remaining time in seconds
        const remainingHours = Math.floor(remainingTime / 3600);
        const remainingMinutes = Math.floor((remainingTime % 3600) / 60);
        const remainingSeconds = remainingTime % 60;

        estimatedTimeElement.textContent = `Estimated Time Remaining: ${formatTime(remainingHours)}:${formatTime(remainingMinutes)}:${formatTime(remainingSeconds)}`;
    } else {
        estimatedTimeElement.textContent = "Estimated Time Remaining: --:--:--";
    }
}

function formatTime(value) {
    return value.toString().padStart(2, "0"); // Ensure two-digit formatting
}

function savePageState() {
    const state = {
        activeSection: document.querySelector(".section.active")?.id || "home",
        bedTemp: document.getElementById("bedTemp").textContent,
        bedTarget: document.getElementById("bedTarget").textContent,
        nozzleTemp: document.getElementById("nozzleTemp").textContent,
        nozzleTarget: document.getElementById("nozzleTarget").textContent,
        progressPercentage: document.getElementById("progress-percentage").textContent,
        elapsedTime: document.getElementById("elapsed-time").textContent,
        estimatedTime: document.getElementById("estimated-time").textContent,
        bedLevelingData: bedLevelingData, // Assuming `bedLevelingData` is a global variable
    };

    localStorage.setItem("pageState", JSON.stringify(state));
    // console.log("Page state saved:", state);
}

function loadPageState() {
    const savedState = JSON.parse(localStorage.getItem("pageState"));

    if (savedState) {
        // Restore active section
        document.querySelectorAll(".section").forEach((section) => {
            section.classList.remove("active");
        });
        document.getElementById(savedState.activeSection)?.classList.add("active");

        // Restore temperature data
        document.getElementById("bedTemp").textContent = savedState.bedTemp;
        document.getElementById("bedTarget").textContent = savedState.bedTarget;
        document.getElementById("nozzleTemp").textContent = savedState.nozzleTemp;
        document.getElementById("nozzleTarget").textContent = savedState.nozzleTarget;

        // Restore print progress
        document.getElementById("progress-percentage").textContent = savedState.progressPercentage;
        document.getElementById("elapsed-time").textContent = savedState.elapsedTime;
        document.getElementById("estimated-time").textContent = savedState.estimatedTime;

        // Restore bed leveling data
        if (savedState.bedLevelingData) {
            bedLevelingData = savedState.bedLevelingData; // Assuming `bedLevelingData` is a global variable
            displayBedLevelingData(); // Re-render the bed leveling matrix
        }

        // console.log("Page state loaded:", savedState);
    }
}

function setNozzleTemperature() {
    const nozzleTempInput = document.getElementById("nozzleTempInput");
    const newNozzleTemp = parseInt(nozzleTempInput.value, 10);

    if (!isNaN(newNozzleTemp)) {
        const gcode = `M104 S${newNozzleTemp}`;
        sendGCode(gcode);
        // console.log(`Sent G-code: ${gcode}`);
    } else {
        alert("Please enter a valid temperature for the nozzle.");
    }
}

function setBedTemperature() {
    const bedTempInput = document.getElementById("bedTempInput");
    const newBedTemp = parseInt(bedTempInput.value, 10);

    if (!isNaN(newBedTemp)) {
        const gcode = `M140 S${newBedTemp}`;
        sendGCode(gcode);
        // console.log(`Sent G-code: ${gcode}`);
    } else {
        alert("Please enter a valid temperature for the bed.");
    }
}

function toggleTemperatureMonitoring() {
    const checkbox = document.getElementById("temperatureMonitoringCheckbox");

    if (checkbox.checked) {
        // Start temperature monitoring
        sendGCode("M155 S5"); // Enable temperature reporting every 5 seconds
        // temperatureMonitoringIntervalID = setInterval(sendTemperatureCommand, 5000); // Call every 5 seconds
        // console.log("Temperature monitoring enabled.");
    } else {
        // Stop temperature monitoring
        sendGCode("M155 S0"); // Disable temperature reporting
        //clearInterval(temperatureMonitoringIntervalID);
        temperatureMonitoringIntervalID = null;
        // console.log("Temperature monitoring disabled.");
    }
}

document.addEventListener("DOMContentLoaded", () => {
    loadPageState(); // Load the saved state when the page loads
});


function activateZOffsetWizard() {
    sendGCode('M121'); // Disable endstops
    sendGCode('M503'); // Get current settings
    document.getElementById('activateZOffsetWizardBtn').style.display = 'none';
    document.getElementById('deactivateZOffsetWizardBtn').style.display = '';
    document.getElementById('zOffsetWizardContent').style.display = 'flex';
}

function deactivateZOffsetWizard() {
    sendGCode('M120'); // Enable endstops
    document.getElementById('activateZOffsetWizardBtn').style.display = '';
    document.getElementById('deactivateZOffsetWizardBtn').style.display = 'none';
    document.getElementById('zOffsetWizardContent').style.display = 'none';
}

function setZOffset() {
    const zOffsetInput = document.getElementById("zOffsetInput");
    if (!zOffsetInput) {
        alert("Z Offset input not found.");
        return;
    }
    const value = parseFloat(zOffsetInput.value);
    if (isNaN(value)) {
        alert("Please enter a valid Z Offset value.");
        return;
    }
    // Send the G-code to set the new Z offset
    sendGCode(`M851 Z${value.toFixed(3)}`);
    // Optionally, save to EEPROM (uncomment if you want to save)
    sendGCode("M500");
    // Optionally, update the display
    document.getElementById("zOffsetValue").textContent = `Z Offset: ${value.toFixed(3)} mm`;
    alert(`Sent: M851 Z${value.toFixed(3)}`);
}





function startSpringsOffsetCheck() {
    springsProbeResults = [null, null, null, null]; // One value per corner
    springsProbeStep = 0;
    springsProbeActive = true;
    document.getElementById("springsOffsetMatrix").textContent = "Probing springs offsets...";
    probeNextCorner();
}

function probeNextCorner() {
    if (!springsProbeActive) return;
    const totalProbes = springsCorners.length; // Only one probe per corner
    if (springsProbeStep >= totalProbes) {
        springsProbeActive = false;
        showSpringsOffsetMatrix();
        return;
    }
    const cornerIdx = springsProbeStep;
    const corner = springsCorners[cornerIdx];
    sendGCode(`G30 X${corner.x} Y${corner.y}`);
    // Wait for response in processLineQueue, then call probeNextCorner() again
}

function handleSpringsProbeResponse(zValue) {
    console.log(`Springs Probe Response: Z=${zValue}`);
    if (!springsProbeActive) return;
    const cornerIdx = springsProbeStep;
    springsProbeResults[cornerIdx] = zValue;
    console.log("SpringsProbeStep:", springsProbeStep);
    springsProbeStep++;
    
    console.log("SpringsProbeResults:", springsProbeResults);
    probeNextCorner();
}

function showSpringsOffsetMatrix() {
    console.log("Springs Probe Results:", springsProbeResults);

    // Use the first probed value as reference
    const reference = springsProbeResults[0];

    // Compute relative offsets (if reference is not null)
    const rel = springsProbeResults.map(val =>
        (val !== null && reference !== null) ? (val - reference) : null
    );

    // Display the relative offset for each corner in a 2x2 matrix (assuming 4 corners)
    let html = "<b>Springs Offset Matrix (Z, relative to first corner):</b><br><table style='margin:auto; border-collapse:collapse;'>";
    html += "<tr>";
    html += `<td style='border:1px solid #ccc; padding:5px;'>${rel[3] !== null ? rel[3].toFixed(3) : "-"}</td>`;
    html += `<td style='border:1px solid #ccc; padding:5px;'>${rel[2] !== null ? rel[2].toFixed(3) : "-"}</td>`;
    html += "</tr><tr>";
    html += `<td style='border:1px solid #ccc; padding:5px;'>${rel[0] !== null ? rel[0].toFixed(3) : "-"}</td>`;
    html += `<td style='border:1px solid #ccc; padding:5px;'>${rel[1] !== null ? rel[1].toFixed(3) : "-"}</td>`;
    html += "</tr></table>";
    document.getElementById("springsOffsetMatrix").innerHTML = html;

    // clear springsProbeResults for next run
    springsProbeResults = [];
}

// Initial connection
connectWebSocket();


