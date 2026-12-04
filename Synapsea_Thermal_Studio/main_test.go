package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func frameJSON(t *testing.T, input any) []byte {
	t.Helper()
	body, err := json.Marshal(map[string]any{"grid": input})
	if err != nil {
		t.Fatal(err)
	}
	return body
}

func TestNormalizeFrame(t *testing.T) {
	values := make([]any, N)
	for i := range values {
		values[i] = 25
	}
	values[0], values[N-1] = 20, 40
	matrix := make([][]any, H)
	for i := range matrix {
		matrix[i] = values[i*W : (i+1)*W]
	}

	for _, grid := range []any{values, matrix} {
		reading, err := normalizeFrame(frameJSON(t, grid))
		if err != nil {
			t.Fatal(err)
		}
		if reading.MinTemp != 20 || reading.MaxTemp != 40 || reading.AvgTemp != 25+10.0/N ||
			reading.HotspotX != W-1 || reading.HotspotY != H-1 || len(reading.Grid) != H {
			t.Fatal("estatísticas ou dimensões incorretas")
		}
		if _, err := time.Parse(time.RFC3339Nano, reading.Timestamp); err != nil || !strings.HasSuffix(reading.Timestamp, "Z") {
			t.Fatal("timestamp precisa representar UTC")
		}
	}

	for _, bad := range []any{nil, "31", 121, -21} {
		values[50] = bad
		for _, grid := range []any{values, matrix} {
			if _, err := normalizeFrame(frameJSON(t, grid)); err == nil {
				t.Errorf("pixel inválido aceito: %v", bad)
			}
		}
	}
	for _, grid := range []any{nil, matrix[:H-1], [][]any{{25}}, values[:N-1]} {
		if _, err := normalizeFrame(frameJSON(t, grid)); err == nil {
			t.Error("dimensões inválidas aceitas")
		}
	}
}

func TestAuthenticatedPOST(t *testing.T) {
	token := strings.Repeat("a", 64)
	values := make([]int, N)
	for i := range values {
		values[i] = 25
	}
	body := frameJSON(t, values)
	for _, status := range []int{201, 400, 401, 403, 500, 307} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			requests := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				requests++
				if r.Method != "POST" || r.Header.Get("X-Device-Id") != "test-board" ||
					r.Header.Get("X-Device-Token") != token || r.Header.Get("Content-Type") != "application/json" {
					t.Error("contrato HTTP incorreto")
				}
				var received ThermalReading
				if json.NewDecoder(r.Body).Decode(&received) != nil || len(received.Grid) != H || len(received.Grid[0]) != W {
					t.Error("grade nativa não recebida")
				}
				w.Header().Set("Location", "/redirect")
				w.WriteHeader(status)
				io.WriteString(w, token)
			}))
			defer server.Close()
			config := saasConfig{endpoint: server.URL, deviceID: "test-board", token: token}
			ok, message := postReading(context.Background(), saasClient, config, body)
			if ok != (status == 201) || strings.Contains(message, token) || requests != 1 {
				t.Error("resultado HTTP inseguro ou incorreto")
			}
			if status != 201 && !strings.Contains(message, strconv.Itoa(status)) {
				t.Error("status HTTP ausente")
			}
			server.Close()
			if ok, _ := postReading(context.Background(), saasClient, config, body); ok {
				t.Error("falha de conexão aceita")
			}
		})
	}
}

func TestSaaSConfig(t *testing.T) {
	t.Setenv("SYNAPSEA_DEVICE_ID", "test-board")
	t.Setenv("SYNAPSEA_DEVICE_TOKEN", strings.Repeat("a", 64))
	for _, endpoint := range []string{"http://127.0.0.1:3001/api/temperature", "https://example.invalid/temperature"} {
		t.Setenv("SYNAPSEA_SAAS_URL", endpoint)
		if config, _ := readSaaSConfig(); config.endpoint != endpoint {
			t.Error("endpoint válido rejeitado")
		}
	}
	for _, endpoint := range []string{"http://example.invalid/", "https://test@example.invalid/", "https://a.invalid/?secret=test"} {
		t.Setenv("SYNAPSEA_SAAS_URL", endpoint)
		if config, _ := readSaaSConfig(); config.endpoint != "" {
			t.Error("endpoint inválido aceito")
		}
	}
	t.Setenv("SYNAPSEA_SAAS_URL", "")
	t.Setenv("SYNAPSEA_DEVICE_TOKEN", "")
	if config, _ := readSaaSConfig(); config.endpoint != "" {
		t.Error("configuração sem token aceita")
	}
}

func TestTransmissionControl(t *testing.T) {
	savedStatus := saasStatus
	t.Cleanup(func() { saasStatus = savedStatus; cancelSend = nil })
	saasStatus = SaaSStatus{Configured: true}

	call := func(method, body string, sameOrigin bool) *httptest.ResponseRecorder {
		request := httptest.NewRequest(method, "http://127.0.0.1/saas/status", strings.NewReader(body))
		if sameOrigin {
			request.Header.Set("Origin", "http://127.0.0.1")
			request.Header.Set("Sec-Fetch-Site", "same-origin")
		}
		response := httptest.NewRecorder()
		handleSaaSStatus(response, request)
		return response
	}
	if response := call("GET", "", false); response.Code != 200 || !strings.Contains(response.Body.String(), "\"enabled\":false") {
		t.Fatal("o Viewer deve começar com a transmissão pausada")
	}
	if code := call("PUT", `{"enabled":true}`, false).Code; code != 403 {
		t.Fatalf("PUT sem origem aceita: %d", code)
	}
	if code := call("PUT", `{"enabled":true}`, true).Code; code != 200 || !saasStatus.Enabled {
		t.Fatalf("falha ao iniciar: %d", code)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	cancelSend = cancel
	if code := call("PUT", `{"enabled":false}`, true).Code; code != 200 || saasStatus.Enabled || ctx.Err() == nil {
		t.Fatalf("falha ao pausar e cancelar o envio: %d", code)
	}
}
