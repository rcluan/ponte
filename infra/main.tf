terraform {
  required_version = ">= 1.6"
  required_providers {
    oci = {
      source  = "oracle/oci"
      version = "~> 6.0"
    }
  }
}

provider "oci" {
  tenancy_ocid     = var.tenancy_ocid
  user_ocid        = var.user_ocid
  fingerprint      = var.fingerprint
  private_key_path = var.private_key_path
  region           = var.region
}

# ── VCN ──────────────────────────────────────────────────────────────────────

resource "oci_core_vcn" "ponte" {
  compartment_id = var.compartment_ocid
  cidr_blocks    = ["10.0.0.0/16"]
  display_name   = "ponte-vcn"
  dns_label      = "ponte"
}

resource "oci_core_internet_gateway" "ponte" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.ponte.id
  display_name   = "ponte-igw"
  enabled        = true
}

resource "oci_core_route_table" "public" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.ponte.id
  display_name   = "ponte-public-rt"

  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_internet_gateway.ponte.id
  }
}

resource "oci_core_security_list" "ponte" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.ponte.id
  display_name   = "ponte-security-list"

  # Allow all outbound traffic
  egress_security_rules {
    destination = "0.0.0.0/0"
    protocol    = "all"
  }

  # SSH
  ingress_security_rules {
    protocol = "6" # TCP
    source   = "0.0.0.0/0"
    tcp_options {
      min = 22
      max = 22
    }
  }

  # HTTP (nginx + certbot ACME challenge)
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options {
      min = 80
      max = 80
    }
  }

  # HTTPS
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options {
      min = 443
      max = 443
    }
  }

  # API (testing without nginx — remove once domain + TLS are set up)
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options {
      min = 3001
      max = 3001
    }
  }

  # Web PWA (testing without nginx — remove once domain + TLS are set up)
  ingress_security_rules {
    protocol = "6"
    source   = "0.0.0.0/0"
    tcp_options {
      min = 8080
      max = 8080
    }
  }
}

resource "oci_core_subnet" "public" {
  compartment_id    = var.compartment_ocid
  vcn_id            = oci_core_vcn.ponte.id
  cidr_block        = "10.0.0.0/24"
  display_name      = "ponte-public-subnet"
  dns_label         = "pub"
  route_table_id    = oci_core_route_table.public.id
  security_list_ids = [oci_core_security_list.ponte.id]

  # Public subnet — instances get a public IP
  prohibit_public_ip_on_vnic = false
}

# ── Compute ───────────────────────────────────────────────────────────────────

# Latest Ubuntu 22.04 image for the chosen shape
data "oci_core_images" "ubuntu" {
  compartment_id           = var.compartment_ocid
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "22.04"
  shape                    = var.shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

resource "oci_core_instance" "ponte" {
  compartment_id      = var.compartment_ocid
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[min(var.availability_domain_index, length(data.oci_identity_availability_domains.ads.availability_domains) - 1)].name
  display_name        = "ponte-server"
  shape               = var.shape

  # shape_config only applies to Flex shapes; ignored for E2.1.Micro
  dynamic "shape_config" {
    for_each = var.shape == "VM.Standard.A1.Flex" ? [1] : []
    content {
      ocpus         = var.instance_ocpus
      memory_in_gbs = var.instance_memory_gbs
    }
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = var.boot_volume_size_gbs
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.public.id
    assign_public_ip = false  # we assign a reserved IP below instead
    display_name     = "ponte-vnic"
  }

  metadata = {
    ssh_authorized_keys = var.ssh_public_key
    # Install Docker and Docker Compose on first boot
    user_data = base64encode(file("${path.module}/cloud-init.yaml"))
  }
}

data "oci_identity_availability_domains" "ads" {
  compartment_id = var.tenancy_ocid
}

# ── Reserved public IP (static — survives instance stop/start) ────────────────

data "oci_core_vnic_attachments" "ponte" {
  compartment_id = var.compartment_ocid
  instance_id    = oci_core_instance.ponte.id
}

data "oci_core_vnic" "ponte" {
  vnic_id = data.oci_core_vnic_attachments.ponte.vnic_attachments[0].vnic_id
}

data "oci_core_private_ips" "ponte" {
  vnic_id = data.oci_core_vnic.ponte.id
}

resource "oci_core_public_ip" "ponte" {
  compartment_id = var.compartment_ocid
  lifetime       = "RESERVED"
  display_name   = "ponte-reserved-ip"
  private_ip_id  = data.oci_core_private_ips.ponte.private_ips[0].id
}
