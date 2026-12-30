package hub

import (
	"context"
	"encoding/json"
	"hash/fnv"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/dootask/whiteboard/internal/auth"
	"github.com/dootask/whiteboard/internal/model"
	"github.com/google/uuid"
)

var collaboratorPalette = []string{
	"#5E9E48",
	"#2F7AE5",
	"#8A63D2",
	"#E67E22",
	"#E04F5F",
	"#0EA5E9",
	"#14B8A6",
	"#D946EF",
}

type PointerState struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Button string  `json:"button,omitempty"`
	Tool   string  `json:"tool,omitempty"`
}

type Collaborator struct {
	ClientID           string          `json:"clientId"`
	UserID             int64           `json:"userId"`
	Nickname           string          `json:"nickname"`
	Avatar             string          `json:"avatar,omitempty"`
	Color              string          `json:"color"`
	IsGuest            bool            `json:"isGuest,omitempty"`
	CanEdit            bool            `json:"canEdit"`
	Pointer            *PointerState   `json:"pointer,omitempty"`
	SelectedElementIDs map[string]bool `json:"selectedElementIds,omitempty"`
}

type InboundMessage struct {
	Type               string          `json:"type"`
	Token              string          `json:"token,omitempty"`
	Ticket             string          `json:"ticket,omitempty"`
	Passcode           string          `json:"password,omitempty"`
	GuestName          string          `json:"guestName,omitempty"`
	Pointer            *PointerState   `json:"pointer,omitempty"`
	SelectedElementIDs map[string]bool `json:"selectedElementIds,omitempty"`
	Elements           json.RawMessage `json:"elements,omitempty"`
	Version            int64           `json:"version,omitempty"`
}

type OutboundMessage struct {
	Type               string          `json:"type"`
	ClientID           string          `json:"clientId,omitempty"`
	UserID             int64           `json:"userId,omitempty"`
	Nickname           string          `json:"nickname,omitempty"`
	Avatar             string          `json:"avatar,omitempty"`
	Color              string          `json:"color,omitempty"`
	CanEdit            bool            `json:"canEdit,omitempty"`
	Collaborators      []Collaborator  `json:"collaborators,omitempty"`
	Pointer            *PointerState   `json:"pointer,omitempty"`
	SelectedElementIDs map[string]bool `json:"selectedElementIds,omitempty"`
	Elements           json.RawMessage `json:"elements,omitempty"`
	AppState           json.RawMessage `json:"appState,omitempty"`
	Files              json.RawMessage `json:"files,omitempty"`
	Version            int64           `json:"version,omitempty"`
	Error              string          `json:"error,omitempty"`
}

type Client struct {
	ID      string
	BoardID string
	User    *model.User
	IsGuest bool
	CanEdit bool
	Color   string
	Pointer *PointerState
	send    chan []byte
	conn    *websocket.Conn
}

type Hub struct {
	auth  *auth.Authenticator
	mu    sync.RWMutex
	rooms map[string]map[string]*Client
}

func New(authenticator *auth.Authenticator) *Hub {
	return &Hub{
		auth:  authenticator,
		rooms: make(map[string]map[string]*Client),
	}
}

func colorForKey(userID int64, key string) string {
	if userID > 0 {
		return collaboratorPalette[int(userID)%len(collaboratorPalette)]
	}
	h := fnv.New32a()
	_, _ = h.Write([]byte(key))
	return collaboratorPalette[int(h.Sum32())%len(collaboratorPalette)]
}

func (h *Hub) OnlineCount(boardID string) int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.rooms[boardID])
}

func (h *Hub) OnlineCounts() map[string]int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	out := make(map[string]int, len(h.rooms))
	for id, m := range h.rooms {
		if len(m) > 0 {
			out[id] = len(m)
		}
	}
	return out
}

func (h *Hub) register(c *Client) []Collaborator {
	h.mu.Lock()
	room := h.rooms[c.BoardID]
	if room == nil {
		room = make(map[string]*Client)
		h.rooms[c.BoardID] = room
	}
	room[c.ID] = c
	list := h.snapshotCollaboratorsLocked(c.BoardID)
	h.mu.Unlock()
	return list
}

func (h *Hub) unregister(c *Client) []Collaborator {
	h.mu.Lock()
	room := h.rooms[c.BoardID]
	if room != nil {
		delete(room, c.ID)
		if len(room) == 0 {
			delete(h.rooms, c.BoardID)
		}
	}
	list := h.snapshotCollaboratorsLocked(c.BoardID)
	h.mu.Unlock()
	return list
}

func (h *Hub) snapshotCollaboratorsLocked(boardID string) []Collaborator {
	room := h.rooms[boardID]
	list := make([]Collaborator, 0, len(room))
	for _, cl := range room {
		list = append(list, Collaborator{
			ClientID: cl.ID,
			UserID:   cl.User.ID,
			Nickname: cl.User.Nickname,
			Avatar:   cl.User.Avatar,
			Color:    cl.Color,
			IsGuest:  cl.IsGuest,
			CanEdit:  cl.CanEdit,
			Pointer:  cl.Pointer,
		})
	}
	return list
}

func (h *Hub) broadcast(boardID, excludeClientID string, msg OutboundMessage) {
	payload, err := json.Marshal(msg)
	if err != nil {
		return
	}
	h.mu.RLock()
	room := h.rooms[boardID]
	targets := make([]*Client, 0, len(room))
	for id, cl := range room {
		if excludeClientID != "" && id == excludeClientID {
			continue
		}
		targets = append(targets, cl)
	}
	h.mu.RUnlock()

	for _, cl := range targets {
		select {
		case cl.send <- payload:
		default:
		}
	}
}

func (h *Hub) BroadcastRestore(board *model.BoardDetail) {
	if board == nil {
		return
	}
	h.broadcast(board.ID, "", OutboundMessage{
		Type:     "scene_restore",
		Elements: board.Elements,
		AppState: board.AppState,
		Files:    board.Files,
		Version:  board.Version,
	})
}

func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request, boardID string, canEditFn func(*model.User) bool) {
	if boardID == "" {
		http.Error(w, "missing board id", http.StatusBadRequest)
		return
	}

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		InsecureSkipVerify: true,
		CompressionMode:    websocket.CompressionContextTakeover,
	})
	if err != nil {
		return
	}
	conn.SetReadLimit(16 * 1024 * 1024)

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	defer func() { _ = conn.Close(websocket.StatusNormalClosure, "bye") }()

	user, err := h.auth.ResolveRequest(r)
	if err != nil {
		authCtx, authCancel := context.WithTimeout(ctx, 10*time.Second)
		_, raw, readErr := conn.Read(authCtx)
		authCancel()
		if readErr != nil {
			_ = conn.Close(websocket.StatusPolicyViolation, "auth required")
			return
		}
		var initMsg InboundMessage
		if err := json.Unmarshal(raw, &initMsg); err != nil || initMsg.Type != "auth" || initMsg.Token == "" {
			_ = conn.Close(websocket.StatusPolicyViolation, "invalid auth message")
			return
		}
		user, err = h.auth.ResolveToken(ctx, initMsg.Token)
		if err != nil || user == nil {
			errPayload, _ := json.Marshal(OutboundMessage{Type: "error", Error: "unauthorized"})
			_ = conn.Write(ctx, websocket.MessageText, errPayload)
			_ = conn.Close(websocket.StatusPolicyViolation, "unauthorized")
			return
		}
	}

	canEdit := true
	if canEditFn != nil {
		canEdit = canEditFn(user)
	}
	clientID := "cl_" + uuid.NewString()[:12]
	client := &Client{
		ID:      clientID,
		BoardID: boardID,
		User:    user,
		IsGuest: false,
		CanEdit: canEdit,
		Color:   colorForKey(user.ID, clientID),
		send:    make(chan []byte, 64),
		conn:    conn,
	}
	h.runClientLoop(ctx, cancel, client)
}

// ServeGuestWS serves external guest WebSocket collaboration for boards with shareEnabled && shareMode=="edit".
func (h *Hub) ServeGuestWS(w http.ResponseWriter, r *http.Request, board *model.BoardDetail, verifyGuest func(ticket, passcode string) bool) {
	if board == nil || !board.ShareEnabled || board.ShareMode != "edit" {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		InsecureSkipVerify: true,
		CompressionMode:    websocket.CompressionContextTakeover,
	})
	if err != nil {
		return
	}
	conn.SetReadLimit(16 * 1024 * 1024)

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	defer func() { _ = conn.Close(websocket.StatusNormalClosure, "bye") }()

	authCtx, authCancel := context.WithTimeout(ctx, 10*time.Second)
	_, raw, readErr := conn.Read(authCtx)
	authCancel()
	if readErr != nil {
		_ = conn.Close(websocket.StatusPolicyViolation, "auth required")
		return
	}
	var initMsg InboundMessage
	if err := json.Unmarshal(raw, &initMsg); err != nil || initMsg.Type != "guest_auth" {
		_ = conn.Close(websocket.StatusPolicyViolation, "invalid guest auth")
		return
	}
	if verifyGuest != nil && !verifyGuest(initMsg.Ticket, initMsg.Passcode) {
		errPayload, _ := json.Marshal(OutboundMessage{Type: "error", Error: "unauthorized"})
		_ = conn.Write(ctx, websocket.MessageText, errPayload)
		_ = conn.Close(websocket.StatusPolicyViolation, "unauthorized")
		return
	}

	guestName := strings.TrimSpace(initMsg.GuestName)
	if guestName == "" {
		guestName = "Guest"
	}
	clientID := "gst_" + uuid.NewString()[:12]
	client := &Client{
		ID:      clientID,
		BoardID: board.ID,
		User: &model.User{
			ID:       0,
			Nickname: guestName,
		},
		IsGuest: true,
		CanEdit: true,
		Color:   colorForKey(0, clientID),
		send:    make(chan []byte, 64),
		conn:    conn,
	}
	h.runClientLoop(ctx, cancel, client)
}

func (h *Hub) runClientLoop(ctx context.Context, cancel context.CancelFunc, client *Client) {
	collabs := h.register(client)
	defer func() {
		remaining := h.unregister(client)
		h.broadcast(client.BoardID, client.ID, OutboundMessage{
			Type:          "presence",
			Collaborators: remaining,
		})
	}()

	if welcomeBytes, err := json.Marshal(OutboundMessage{
		Type:          "welcome",
		ClientID:      client.ID,
		UserID:        client.User.ID,
		Nickname:      client.User.Nickname,
		Avatar:        client.User.Avatar,
		Color:         client.Color,
		CanEdit:       client.CanEdit,
		Collaborators: collabs,
	}); err == nil {
		select {
		case client.send <- welcomeBytes:
		default:
		}
	}

	h.broadcast(client.BoardID, client.ID, OutboundMessage{
		Type:          "presence",
		Collaborators: collabs,
	})

	writeDone := make(chan struct{})
	go func() {
		defer close(writeDone)
		ticker := time.NewTicker(25 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case data, ok := <-client.send:
				if !ok {
					return
				}
				writeCtx, writeCancel := context.WithTimeout(ctx, 10*time.Second)
				err := client.conn.Write(writeCtx, websocket.MessageText, data)
				writeCancel()
				if err != nil {
					cancel()
					return
				}
			case <-ticker.C:
				pingCtx, pingCancel := context.WithTimeout(ctx, 8*time.Second)
				err := client.conn.Ping(pingCtx)
				pingCancel()
				if err != nil {
					cancel()
					return
				}
			}
		}
	}()

	for {
		_, data, err := client.conn.Read(ctx)
		if err != nil {
			break
		}
		var msg InboundMessage
		if err := json.Unmarshal(data, &msg); err != nil {
			continue
		}

		switch msg.Type {
		case "ping":
			pongBytes, _ := json.Marshal(OutboundMessage{Type: "pong"})
			select {
			case client.send <- pongBytes:
			default:
			}
		case "cursor":
			client.Pointer = msg.Pointer
			h.broadcast(client.BoardID, client.ID, OutboundMessage{
				Type:               "cursor",
				ClientID:           client.ID,
				UserID:             client.User.ID,
				Nickname:           client.User.Nickname,
				Avatar:             client.User.Avatar,
				Color:              client.Color,
				Pointer:            msg.Pointer,
				SelectedElementIDs: msg.SelectedElementIDs,
			})
		case "scene_update":
			if !client.CanEdit {
				errBytes, _ := json.Marshal(OutboundMessage{Type: "error", Error: "readonly"})
				select {
				case client.send <- errBytes:
				default:
				}
				continue
			}
			if len(msg.Elements) > 0 {
				h.broadcast(client.BoardID, client.ID, OutboundMessage{
					Type:     "scene_update",
					ClientID: client.ID,
					UserID:   client.User.ID,
					Nickname: client.User.Nickname,
					Elements: msg.Elements,
					Version:  msg.Version,
				})
			}
		default:
			log.Printf("[whiteboard] unknown ws message type=%q from user=%d", msg.Type, client.User.ID)
		}
	}

	cancel()
	<-writeDone
}
