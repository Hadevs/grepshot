import SwiftUI

struct WateringView: View {
    let plant: Plant
    @State private var reminds = true

    var body: some View {
        Form {
            Section("Water") {
                LabeledContent("Last watered", value: plant.watered, format: .relative(presentation: .named))
                Text("Water again in \(plant.days) days")
            }
            Section {
                Toggle("Remind me in the morning", isOn: $reminds)
            } footer: {
                Text("Too much water harms this plant more than too little.")
            }
            Button("I watered it today") { plant.water() }
        }
        .navigationTitle("Watering plan")
    }
}
