package main

import (
	"bytes"
	"context"
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"log"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

//go:embed web/*
var assets embed.FS

const (
	W = 80
	H = 62
	N = W * H

	sensorURL = "http://192.168.4.1/frame"

	sendInterval = time.Second
)

type ThermalReading struct {
	Grid      [][]float64 `json:"grid"`
	MinTemp   float64     `json:"minTemp"`
	AvgTemp   float64     `json:"avgTemp"`
	MaxTemp   float64     `json:"maxTemp"`
	HotspotX  int         `json:"hotspotX"`
	HotspotY  int         `json:"hotspotY"`
	Timestamp string      `json:"timestamp"`
}

type SaaSStatus struct {
	Configured bool   `json:"configured"`
	Enabled    bool   `json:"enabled"`
	Connected  bool   `json:"connected"`
	Sent       int    `json:"sent"`
	LastSend   string `json:"lastSend"`
	Message    string `json:"message"`
}

var (
	mu sync.Mutex

	lastAttempt time.Time
	sending     bool
	cancelSend  context.CancelFunc

	saasStatus = SaaSStatus{
		Message: "Aguardando dados do sensor",
	}

	saasClient = &http.Client{
		Timeout: 4 * time.Second,
		Transport: &http.Transport{
			Proxy: nil,
		},
		CheckRedirect: func(
			*http.Request,
			[]*http.Request,
		) error {
			return http.ErrUseLastResponse
		},
	}
)

func normalizeFrame(body []byte) (ThermalReading, error) {
	var reading ThermalReading

	var raw struct {
		Grid json.RawMessage `json:"grid"`
	}

	if err := json.Unmarshal(body, &raw); err != nil {
		return reading, err
	}

	var samples []*float64

	if err := json.Unmarshal(raw.Grid, &samples); err != nil {
		var matrix [][]*float64

		if err := json.Unmarshal(raw.Grid, &matrix); err != nil {
			return reading, fmt.Errorf("grid invalido")
		}

		if len(matrix) != H {
			return reading, fmt.Errorf("altura invalida")
		}

		samples = nil

		for _, row := range matrix {
			if len(row) != W {
				return reading, fmt.Errorf("largura invalida")
			}

			samples = append(samples, row...)
		}
	}

	if len(samples) != N {
		return reading, fmt.Errorf(
			"esperados %d valores, recebidos %d",
			N, len(samples),
		)
	}

	minTemp := math.Inf(1)
	maxTemp := math.Inf(-1)
	sum := 0.0
	hotspot := 0

	values := make([]float64, N)
	for i, sample := range samples {
		if sample == nil {
			return reading, fmt.Errorf("temperatura nula no pixel %d", i)
		}
		value := *sample
		values[i] = value
		if math.IsNaN(value) ||
			math.IsInf(value, 0) ||
			value < -20 ||
			value > 120 {

			return reading, fmt.Errorf(
				"temperatura invalida no pixel %d", i,
			)
		}

		if value < minTemp {
			minTemp = value
		}

		if value > maxTemp {
			maxTemp = value
			hotspot = i
		}

		sum += value
	}

	grid := make([][]float64, H)

	for y := 0; y < H; y++ {
		grid[y] = values[y*W : (y+1)*W]
	}

	reading = ThermalReading{
		Grid:      grid,
		MinTemp:   minTemp,
		AvgTemp:   sum / float64(N),
		MaxTemp:   maxTemp,
		HotspotX:  hotspot % W,
		HotspotY:  hotspot / W,
		Timestamp: time.Now().UTC().Format(time.RFC3339Nano),
	}

	return reading, nil
}

type saasConfig struct {
	endpoint string
	deviceID string
	token    string
}

func readSaaSConfig() (saasConfig, string) {
	config := saasConfig{
		endpoint: os.Getenv("SYNAPSEA_SAAS_URL"),
		deviceID: os.Getenv("SYNAPSEA_DEVICE_ID"),
		token:    os.Getenv("SYNAPSEA_DEVICE_TOKEN"),
	}
	if config.endpoint == "" {
		config.endpoint = "http://127.0.0.1:3001/api/temperature"
	}

	if len(config.deviceID) == 0 || len(config.deviceID) > 80 ||
		strings.IndexFunc(config.deviceID, func(r rune) bool { return r < 33 || r > 126 }) >= 0 ||
		!regexp.MustCompile("^[a-f0-9]{64}$").MatchString(config.token) {
		return saasConfig{}, "Configure o ID e o token da PCB no ambiente local"
	}

	endpoint, err := url.Parse(config.endpoint)
	if err != nil || endpoint.Hostname() == "" || endpoint.User != nil ||
		endpoint.RawQuery != "" || endpoint.Fragment != "" {
		return saasConfig{}, "URL da API inválida"
	}

	ip := net.ParseIP(endpoint.Hostname())
	local := ip != nil && ip.IsLoopback()
	if endpoint.Scheme != "https" && !(endpoint.Scheme == "http" && local) {
		return saasConfig{}, "Use HTTPS ou HTTP em um endereço de loopback"
	}
	return config, "Transmissão pausada"
}

func postReading(ctx context.Context, client *http.Client, config saasConfig, body []byte) (bool, string) {
	reading, err := normalizeFrame(body)
	if err != nil {
		return false, "Quadro do sensor inválido"
	}
	payload, err := json.Marshal(reading)
	if err != nil {
		return false, "Falha ao preparar a leitura"
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, config.endpoint, bytes.NewReader(payload))
	if err != nil {
		return false, "URL da API inválida"
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Device-Id", config.deviceID)
	req.Header.Set("X-Device-Token", config.token)

	resp, err := client.Do(req)
	if err != nil {
		return false, "API indisponível ou conexão TLS inválida"
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10))

	switch resp.StatusCode {
	case http.StatusCreated:
		return true, "Quadro do sensor aceito pelo SaaS"
	case http.StatusBadRequest:
		return false, "HTTP 400 · A API rejeitou o quadro"
	case http.StatusUnauthorized:
		return false, "HTTP 401 · Verifique as credenciais da PCB"
	case http.StatusForbidden:
		return false, "HTTP 403 · Verifique o vínculo e o tipo da PCB"
	default:
		return false, fmt.Sprintf("API retornou HTTP %d", resp.StatusCode)
	}
}

func sendToSaaS(config saasConfig, body []byte) {
	mu.Lock()
	if !saasStatus.Enabled || sending || time.Since(lastAttempt) < sendInterval {
		mu.Unlock()
		return
	}

	lastAttempt = time.Now()
	sending = true
	ctx, cancel := context.WithCancel(context.Background())
	cancelSend = cancel
	mu.Unlock()

	go func() {
		defer cancel()
		accepted, message := postReading(ctx, saasClient, config, body)

		mu.Lock()
		defer mu.Unlock()
		sending = false
		cancelSend = nil
		if ctx.Err() != nil {
			return
		}
		saasStatus.Connected = accepted
		saasStatus.Message = message
		if accepted {
			saasStatus.Sent++
			saasStatus.LastSend = time.Now().UTC().Format(time.RFC3339)
		}
	}()
}

func handleSaaSStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPut {
		if r.Header.Get("Origin") != "http://"+r.Host || r.Header.Get("Sec-Fetch-Site") != "same-origin" {
			http.Error(w, "Origem inválida", http.StatusForbidden)
			return
		}
		var change struct {
			Enabled *bool `json:"enabled"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 512)).Decode(&change) != nil || change.Enabled == nil {
			http.Error(w, "Controle inválido", http.StatusBadRequest)
			return
		}
		mu.Lock()
		if !saasStatus.Configured {
			mu.Unlock()
			http.Error(w, "Configure as credenciais da PCB", http.StatusConflict)
			return
		}
		if saasStatus.Enabled != *change.Enabled {
			saasStatus.Enabled = *change.Enabled
			saasStatus.Connected = false
			saasStatus.Message = "Aguardando quadro do sensor"
			if !saasStatus.Enabled {
				saasStatus.Message = "Transmissão pausada"
				if cancelSend != nil {
					cancelSend()
				}
			}
		}
		mu.Unlock()
	} else if r.Method != http.MethodGet {
		http.Error(w, "Método inválido", http.StatusMethodNotAllowed)
		return
	}

	mu.Lock()
	status := saasStatus
	mu.Unlock()

	if status.Connected {
		last, err := time.Parse(
			time.RFC3339,
			status.LastSend,
		)

		if err != nil || time.Since(last) > 8*time.Second {
			status.Connected = false
			status.Message = "Sem transmissao recente"
		}
	}

	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")

	json.NewEncoder(w).Encode(status)
}

func main() {
	config, message := readSaaSConfig()
	saasStatus = SaaSStatus{Configured: config.endpoint != "", Message: message}
	root, err := fs.Sub(assets, "web")

	if err != nil {
		log.Fatal(err)
	}

	mux := http.NewServeMux()

	client := &http.Client{
		Timeout: 4 * time.Second,
		Transport: &http.Transport{
			Proxy:             nil,
			DisableKeepAlives: true,
		},
		CheckRedirect: func(
			*http.Request,
			[]*http.Request,
		) error {
			return http.ErrUseLastResponse
		},
	}

	mux.HandleFunc("/frame", func(
		w http.ResponseWriter,
		r *http.Request,
	) {
		if r.Method != http.MethodGet {
			http.Error(w, "Metodo invalido", 405)
			return
		}

		req, err := http.NewRequestWithContext(
			r.Context(),
			http.MethodGet,
			sensorURL,
			nil,
		)

		if err != nil {
			http.Error(w, "Requisicao invalida", 500)
			return
		}

		resp, err := client.Do(req)

		if err != nil {
			http.Error(
				w,
				"Sensor indisponivel. Conecte-se a Synapsea-Termico.",
				503,
			)
			return
		}

		defer resp.Body.Close()

		body, err := io.ReadAll(
			io.LimitReader(resp.Body, 200001),
		)

		if err != nil || len(body) > 200000 {
			http.Error(w, "Quadro invalido", 502)
			return
		}

		// Envia somente quadros recebidos do sensor.
		if resp.StatusCode == http.StatusOK {
			sendToSaaS(config, body)
		}

		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(resp.StatusCode)
		w.Write(body)
	})

	mux.HandleFunc("/saas/status", handleSaaSStatus)

	mux.Handle("/", http.FileServer(http.FS(root)))

	l, err := net.Listen("tcp", "127.0.0.1:0")

	if err != nil {
		log.Fatal(err)
	}

	url := "http://" + l.Addr().String()

	fmt.Println("====================================")
	fmt.Println("Synapsea Thermal Studio 3.1")
	fmt.Println("Viewer:", url)
	fmt.Println("SaaS:", message)
	fmt.Println("Mantenha esta janela aberta.")
	fmt.Println("Ctrl+C para sair.")
	fmt.Println("====================================")

	if os.Getenv("SYNAPSEA_NO_BROWSER") == "" {
		switch runtime.GOOS {
		case "windows":
			exec.Command(
				"rundll32",
				"url.dll,FileProtocolHandler",
				url,
			).Start()

		case "darwin":
			exec.Command("open", url).Start()

		default:
			exec.Command("xdg-open", url).Start()
		}
	}

	log.Fatal((&http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Host != l.Addr().String() {
				http.Error(w, "Host inválido", http.StatusForbidden)
				return
			}
			mux.ServeHTTP(w, r)
		}),
		ReadHeaderTimeout: 5 * time.Second,
	}).Serve(l))
}
