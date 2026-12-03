package main
import("embed";"io";"io/fs";"log";"net";"net/http";"os";"os/exec";"runtime";"time";"fmt")
//go:embed web/*
var assets embed.FS
func main(){
 root,_:=fs.Sub(assets,"web"); mux:=http.NewServeMux(); client:=&http.Client{Timeout:4*time.Second,Transport:&http.Transport{Proxy:nil,DisableKeepAlives:true},CheckRedirect:func(*http.Request,[]*http.Request)error{return http.ErrUseLastResponse}}
 mux.HandleFunc("/frame",func(w http.ResponseWriter,r *http.Request){if r.Method!="GET"{http.Error(w,"Metodo invalido",405);return}; req,_:=http.NewRequestWithContext(r.Context(),"GET","http://192.168.4.1/frame",nil); resp,e:=client.Do(req);if e!=nil{http.Error(w,"Sensor indisponivel. Conecte-se a Synapsea-Termico.",503);return};defer resp.Body.Close();b,e:=io.ReadAll(io.LimitReader(resp.Body,200001));if e!=nil||len(b)>200000{http.Error(w,"Quadro invalido",502);return};w.Header().Set("Cache-Control","no-store");w.Header().Set("Content-Type","application/json");w.WriteHeader(resp.StatusCode);w.Write(b)})
 mux.Handle("/",http.FileServer(http.FS(root))); l,e:=net.Listen("tcp","127.0.0.1:0");if e!=nil{log.Fatal(e)};url:="http://"+l.Addr().String();fmt.Println("Synapsea Thermal Studio 3.1\n",url,"\nMantenha esta janela aberta. Ctrl+C para sair.");if os.Getenv("SYNAPSEA_NO_BROWSER")==""{switch runtime.GOOS{case "windows":exec.Command("rundll32","url.dll,FileProtocolHandler",url).Start();case "darwin":exec.Command("open",url).Start();default:exec.Command("xdg-open",url).Start()}};log.Fatal((&http.Server{Handler:mux,ReadHeaderTimeout:5*time.Second}).Serve(l))
}
