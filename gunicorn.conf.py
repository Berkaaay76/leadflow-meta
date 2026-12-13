# Ein Prozess mit mehreren Threads: SQLite, Status-Cache und Hintergrund-Abrufe teilen sich
# so denselben Speicher. Für eine Agentur-Instanz mit wenigen Leads pro Minute reicht das.
bind = "0.0.0.0:3000"
workers = 1
worker_class = "gthread"
threads = 8
timeout = 30
graceful_timeout = 20

# Zugriffslog ohne Query-String: Meta schickt das Verify Token als URL-Parameter.
accesslog = "-"
access_log_format = '%(h)s "%(m)s %(U)s" %(s)s %(B)s %(M)sms'

# Den Steuer-Socket (gunicornc) braucht der Container nicht; er läge sonst im
# schreibgeschützten Home-Verzeichnis.
control_socket_disable = True
