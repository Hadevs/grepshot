import SwiftUI

struct PlantListView: View {
    let plants: [Plant]

    var body: some View {
        List(plants) { plant in
            NavigationLink(plant.name) { WateringView(plant: plant) }
        }
        .overlay {
            if plants.isEmpty { Text("Add your first plant") }
        }
        .navigationTitle("My plants")
    }
}
